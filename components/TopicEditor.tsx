import React, { useState, useEffect } from 'react';
import { Topic, MediaItem, FileSystemDirectoryHandle, FileSystemHandle } from '../types';
import { Upload, Image as ImageIcon, MessageSquare, Clock, Sparkles, Wand2, Mic } from 'lucide-react';
import { ScormManager } from '../services/scormManager';
import { generateImageFromPrompt, transcribeAudioToVTT } from '../services/geminiService';

interface TopicEditorProps {
  topic: Topic;
  onChange: (updatedTopic: Topic) => void;
  assetsHandle: FileSystemDirectoryHandle | null;
  onAssetCreate: (file: File, id: string) => Promise<void>;
}

export const TopicEditor: React.FC<TopicEditorProps> = ({ topic, onChange, assetsHandle, onAssetCreate }) => {
  const [generatingImg, setGeneratingImg] = useState<number | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  // Effect to load media previews from FileSystem
  useEffect(() => {
    const loadPreviews = async () => {
      if (!assetsHandle || !topic.media) return;
      
      const newPreviews: Record<string, string> = {};
      
      for (const media of topic.media) {
        if (!media.storageId) continue;
        const fileName = `${media.storageId}.${media.type === 'audio' ? 'mp3' : 'png'}`; // Simplified extension logic
        
        try {
          // Try to find file with various extensions if strict naming isn't guaranteed
          // For now assuming exact match or standard extensions
          // @ts-ignore
          for await (const entry of assetsHandle.values()) {
             // Cast to FileSystemHandle to avoid "unknown" type error
             const handle = entry as unknown as FileSystemHandle;
             if (handle.name.startsWith(media.storageId)) {
                const fileHandle = await assetsHandle.getFileHandle(handle.name);
                const file = await fileHandle.getFile();
                newPreviews[media.id] = URL.createObjectURL(file);
                break;
             }
          }
        } catch (e) {
          console.warn("Could not load preview for", media.storageId);
        }
      }
      setPreviews(newPreviews);
    };

    loadPreviews();
    
    // Cleanup URLs
    return () => {
      Object.values(previews).forEach(url => URL.revokeObjectURL(url));
    };
  }, [topic.media, assetsHandle]);

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange({ ...topic, content: e.target.value });
  };

  const handleNarrationChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange({ ...topic, narration: e.target.value });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const type = file.type.startsWith('image') ? 'image' : file.type.startsWith('audio') ? 'audio' : 'video';
    const storageId = ScormManager.generateStorageId(type);
    
    // Rename file to match storage ID structure
    const ext = file.name.split('.').pop();
    const newFile = new File([file], `${storageId}.${ext}`, { type: file.type });

    // Save to Disk via App Handler
    await onAssetCreate(newFile, storageId);

    const newMedia: MediaItem = {
      id: `media-${Date.now()}`,
      storageId: storageId,
      type: type as any,
      title: file.name,
      url: "" // Will be loaded by effect
    };

    const updatedMedia = topic.media ? [...topic.media, newMedia] : [newMedia];
    onChange({ ...topic, media: updatedMedia });
  };

  const handleGenerateImage = async (promptIndex: number, promptText: string) => {
    const apiKey = process.env.API_KEY || prompt("Please enter Gemini API Key:");
    if (!apiKey) return;

    setGeneratingImg(promptIndex);
    try {
       const base64Data = await generateImageFromPrompt(apiKey, promptText);
       
       // Convert Base64 to Blob/File
       const byteCharacters = atob(base64Data);
       const byteNumbers = new Array(byteCharacters.length);
       for (let i = 0; i < byteCharacters.length; i++) {
         byteNumbers[i] = byteCharacters.charCodeAt(i);
       }
       const byteArray = new Uint8Array(byteNumbers);
       const blob = new Blob([byteArray], { type: "image/png" });
       
       const storageId = ScormManager.generateStorageId('image');
       const file = new File([blob], `${storageId}.png`, { type: "image/png" });

       // Save to sidecar
       await onAssetCreate(file, storageId);

       // Update Topic
       const newMedia: MediaItem = {
         id: `media-${Date.now()}`,
         storageId: storageId,
         type: 'image',
         title: `AI Generated: ${promptText.substring(0, 15)}...`
       };

       const updatedMedia = topic.media ? [...topic.media, newMedia] : [newMedia];
       onChange({ ...topic, media: updatedMedia });

    } catch (e) {
      alert("Failed to generate image. See console.");
    } finally {
      setGeneratingImg(null);
    }
  };

  const handleTranscribe = async () => {
    // Find first audio file
    const audioItem = topic.media?.find(m => m.type === 'audio');
    if (!audioItem) {
      alert("No audio file attached to transcribe.");
      return;
    }

    const apiKey = process.env.API_KEY || prompt("Please enter Gemini API Key:");
    if (!apiKey) return;
    
    setTranscribing(true);
    try {
       // Need to get the actual File object again from handle
       let file: File | null = null;
       if (assetsHandle) {
          // @ts-ignore
          for await (const entry of assetsHandle.values()) {
             // Cast to FileSystemHandle for the second loop as well
             const handle = entry as unknown as FileSystemHandle;
             if (handle.name.startsWith(audioItem.storageId)) {
                const fileHandle = await assetsHandle.getFileHandle(handle.name);
                file = await fileHandle.getFile();
                break;
             }
          }
       }

       if (!file) throw new Error("Audio file not found in assets folder");

       const vtt = await transcribeAudioToVTT(apiKey, file);
       onChange({ ...topic, caption: vtt });

    } catch (e) {
       console.error(e);
       alert("Transcription failed.");
    } finally {
      setTranscribing(false);
    }
  };

  const validateVTT = (vtt: string) => {
     const regex = /\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}/;
     return regex.test(vtt) || vtt === '';
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
        <label className="block text-sm font-medium text-slate-700 mb-1">Topic Title</label>
        <input
          type="text"
          value={topic.title}
          onChange={(e) => onChange({ ...topic, title: e.target.value })}
          className="w-full text-xl font-bold border-b-2 border-slate-200 focus:border-blue-500 focus:outline-none py-2 text-slate-900 bg-white"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        
        {/* Main Content Area */}
        <div className="xl:col-span-2 space-y-6">
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800 mb-3 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-blue-500" />
              HTML Content
            </h3>
            <textarea
              value={topic.content}
              onChange={handleContentChange}
              rows={12}
              className="w-full p-3 bg-slate-50 text-slate-900 border border-slate-200 rounded-md font-mono text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              placeholder="Enter HTML content..."
            />
          </div>

           <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800 mb-3">Narration Script</h3>
            <textarea
              value={topic.narration || ''}
              onChange={handleNarrationChange}
              rows={4}
              className="w-full p-3 bg-white text-slate-900 border border-slate-200 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              placeholder="Script for voiceover..."
            />
          </div>
        </div>

        {/* Side Panel (Media & Metadata) */}
        <div className="space-y-6">
          
          {/* AI Asset Studio */}
          <div className="bg-slate-900 p-6 rounded-lg shadow-lg border border-slate-800 text-white">
             <h3 className="text-sm font-bold mb-4 flex items-center gap-2 text-purple-400">
               <Sparkles className="w-4 h-4" />
               AI Asset Studio
             </h3>
             <div className="space-y-4">
                {topic.imagePrompts?.map((prompt, i) => (
                   <div key={i} className="bg-slate-800 p-3 rounded border border-slate-700">
                      <p className="text-xs text-slate-300 mb-2 italic line-clamp-2">"{prompt}"</p>
                      <button 
                        onClick={() => handleGenerateImage(i, prompt)}
                        disabled={generatingImg === i}
                        className="w-full py-1.5 bg-purple-600 hover:bg-purple-500 text-xs font-semibold rounded flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                         {generatingImg === i ? <Wand2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                         Generate & Add to Library
                      </button>
                   </div>
                ))}
                {(!topic.imagePrompts || topic.imagePrompts.length === 0) && (
                   <p className="text-xs text-slate-500 text-center">No image prompts generated by AI yet.</p>
                )}
             </div>
          </div>

          {/* Media Manager */}
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800 mb-3 flex items-center justify-between">
              <span>Media Assets</span>
              <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded ${assetsHandle ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                {assetsHandle ? 'Assets Linked' : 'No Folder Access'}
              </span>
            </h3>
            
            <div className="space-y-3 mb-4 max-h-64 overflow-y-auto">
              {topic.media?.map(m => (
                <div key={m.id} className="flex flex-col gap-2 p-2 bg-slate-50 rounded border border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-slate-200 rounded flex items-center justify-center shrink-0 overflow-hidden">
                      {m.type === 'image' && previews[m.id] ? (
                          <img src={previews[m.id]} alt="preview" className="w-full h-full object-cover" />
                      ) : m.type === 'audio' ? (
                          <Mic className="w-5 h-5 text-slate-500" />
                      ) : (
                          <Clock className="w-5 h-5 text-slate-500" />
                      )}
                    </div>
                    <div className="overflow-hidden flex-1">
                      <p className="text-xs font-medium text-slate-700 truncate">{m.title || m.storageId}</p>
                      <p className="text-[10px] text-slate-500 truncate">{m.storageId}</p>
                    </div>
                  </div>
                  {m.type === 'audio' && (
                     <audio controls src={previews[m.id]} className="w-full h-6" />
                  )}
                </div>
              ))}
              {(!topic.media || topic.media.length === 0) && (
                <p className="text-xs text-slate-400 italic">No media attached.</p>
              )}
            </div>

            <label className={`flex items-center justify-center w-full px-4 py-2 border-2 border-dashed rounded-md transition-colors group ${assetsHandle ? 'bg-white border-slate-300 cursor-pointer hover:border-blue-400 hover:bg-blue-50' : 'bg-slate-100 border-slate-200 cursor-not-allowed'}`}>
              <Upload className="w-4 h-4 text-slate-400 group-hover:text-blue-500 mr-2" />
              <span className="text-sm text-slate-600 group-hover:text-blue-600">Upload Media</span>
              <input type="file" className="hidden" onChange={handleFileUpload} disabled={!assetsHandle} />
            </label>
          </div>

          {/* Captions */}
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
             <div className="flex justify-between items-center mb-3">
                <h3 className="text-sm font-semibold text-slate-800">Captions (WebVTT)</h3>
                <button 
                  onClick={handleTranscribe}
                  disabled={transcribing || !assetsHandle}
                  className="text-[10px] flex items-center gap-1 bg-blue-50 text-blue-600 px-2 py-1 rounded hover:bg-blue-100 disabled:opacity-50"
                >
                  <Mic className="w-3 h-3" />
                  {transcribing ? 'Transcribing...' : 'Auto-Transcribe'}
                </button>
             </div>
             <textarea
              value={topic.caption || ''}
              onChange={(e) => onChange({ ...topic, caption: e.target.value })}
              rows={6}
              className={`w-full p-2 bg-white text-slate-900 text-xs font-mono border rounded-md focus:outline-none ${
                validateVTT(topic.caption || '') ? 'border-slate-200 focus:border-blue-500' : 'border-red-300 focus:border-red-500'
              }`}
              placeholder="WEBVTT..."
            />
          </div>

        </div>
      </div>
    </div>
  );
};