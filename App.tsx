import React, { useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopicEditor } from './components/TopicEditor';
import { AssessmentEditor } from './components/AssessmentEditor';
import { AIGeneratorModal } from './components/AIGeneratorModal';
import { ScormManager } from './services/scormManager';
import { ScormPackager } from './services/scormPackager';
import { ScormProject, ViewState, Topic, ProjectContext, FileSystemDirectoryHandle, FileSystemFileHandle } from './types';
import { Loader2, PlusCircle, AlertTriangle, FolderOpen, Download } from 'lucide-react';

const App: React.FC = () => {
  const [context, setContext] = useState<ProjectContext | null>(null);
  const [view, setView] = useState<ViewState>('welcome');
  const [isAIMode, setIsAIMode] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New Workflow: Open Directory
  const handleOpenFolder = async () => {
    try {
      // @ts-ignore - File System Access API
      const rootHandle: FileSystemDirectoryHandle = await window.showDirectoryPicker();
      
      let projectHandle: FileSystemFileHandle | null = null;
      let assetsHandle = null;
      let projectData = null;

      // Scan for .scormproj and _assets
      // @ts-ignore
      for await (const entry of rootHandle.values()) {
        if (entry.kind === 'file' && entry.name.endsWith('.scormproj')) {
          const fileEntry = entry as FileSystemFileHandle;
          projectHandle = fileEntry;
          const file = await fileEntry.getFile();
          const text = await file.text();
          projectData = ScormManager.parseProject(text);
        } else if (entry.kind === 'directory' && entry.name.endsWith('_assets')) {
          assetsHandle = entry;
        }
      }

      if (!projectData) {
        throw new Error("No .scormproj file found in this folder.");
      }

      // If assets folder doesn't exist, try to create it based on project name convention
      if (!assetsHandle && projectData) {
         try {
           const assetsName = `${projectData.project.name.replace(/\s+/g, '_')}_assets`;
           assetsHandle = await rootHandle.getDirectoryHandle(assetsName, { create: true });
         } catch (e) {
           console.warn("Could not create assets folder automatically");
         }
      }

      setContext({
        projectData,
        projectHandle,
        assetsHandle,
        rootHandle
      });
      setView('welcome');
      setError(null);

    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setError(err.message || "Failed to access folder.");
      }
    }
  };

  const handleSave = async () => {
    if (!context || !context.projectHandle) return;

    try {
      const finalProject = ScormManager.prepareForSave(context.projectData);
      const jsonString = JSON.stringify(finalProject, null, 2);
      
      const writable = await context.projectHandle.createWritable();
      await writable.write(jsonString);
      await writable.truncate(jsonString.length); // Ensure clean overwrite
      await writable.close();
      
      // Update state with saved data (timestamps updated)
      setContext({ ...context, projectData: finalProject });
      alert("Project saved successfully to disk.");
    } catch (e) {
      console.error(e);
      alert("Failed to save project file.");
    }
  };

  const handleExportScorm = async () => {
    if (!context) return;
    setIsExporting(true);
    try {
      const zipBlob = await ScormPackager.createScormPackage(context.projectData, context.assetsHandle);
      
      // Trigger download
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${context.projectData.project.name.replace(/\s+/g, '_')}_SCORM1.2.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error(e);
      alert("Failed to export SCORM package.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleAssetCreate = async (file: File, id: string) => {
    if (!context?.assetsHandle) {
      alert("No asset folder linked.");
      return;
    }
    try {
      const fileHandle = await context.assetsHandle.getFileHandle(file.name, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(file);
      await writable.close();
    } catch (e) {
      console.error("Failed to write asset", e);
      throw e;
    }
  };

  const updateProjectData = (updater: (prev: ScormProject) => ScormProject) => {
    if (!context) return;
    const newData = updater(context.projectData);
    setContext({ ...context, projectData: newData });
  };

  const updateTopic = (updatedTopic: Topic) => {
    updateProjectData(prev => {
      const newTopics = prev.courseContent.topics.map(t => 
        t.id === updatedTopic.id ? updatedTopic : t
      );
      return {
        ...prev,
        courseContent: { ...prev.courseContent, topics: newTopics }
      };
    });
  };

  const addAITopic = (partialTopic: Partial<Topic>) => {
    updateProjectData(prev => {
        const newTopic: Topic = {
            id: `topic-${Date.now()}`,
            title: partialTopic.title || 'New Topic',
            content: partialTopic.content || '',
            narration: partialTopic.narration || '',
            duration: 5,
            imageKeywords: [],
            imagePrompts: partialTopic.imagePrompts || [],
            media: [],
            knowledgeCheck: partialTopic.knowledgeCheck
        };
        return {
            ...prev,
            courseContent: {
                ...prev.courseContent,
                topics: [...prev.courseContent.topics, newTopic]
            }
        };
    });
    // @ts-ignore
    if(context?.projectData) {
       // Need to defer navigation slightly or handle finding ID from updated state
       // Simplified here by just navigating to list
       setView('topic-list');
    }
  };

  // Render Content based on View State
  const renderContent = () => {
    if (!context) return null;
    const { projectData } = context;

    if (view === 'welcome') {
      return (
        <div className="max-w-4xl mx-auto bg-white p-8 rounded shadow-sm border border-slate-200">
            <h2 className="text-2xl font-bold mb-4">Welcome Page Editor</h2>
            <textarea 
                className="w-full p-4 border rounded font-mono text-sm bg-slate-50 text-slate-900" 
                rows={10}
                value={projectData.courseContent.welcomePage.content}
                onChange={(e) => {
                    const updated = { ...projectData.courseContent.welcomePage, content: e.target.value };
                    updateProjectData(p => ({ ...p, courseContent: { ...p.courseContent, welcomePage: updated } }));
                }}
            />
        </div>
      );
    }
    
    if (view === 'objectives') {
        return (
            <div className="max-w-4xl mx-auto bg-white p-8 rounded shadow-sm border border-slate-200">
                <h2 className="text-2xl font-bold mb-4">Learning Objectives Editor</h2>
                <textarea 
                    className="w-full p-4 border rounded font-mono text-sm bg-slate-50 text-slate-900" 
                    rows={10}
                    value={projectData.courseContent.learningObjectivesPage.content}
                    onChange={(e) => {
                        const updated = { ...projectData.courseContent.learningObjectivesPage, content: e.target.value };
                        updateProjectData(p => ({ ...p, courseContent: { ...p.courseContent, learningObjectivesPage: updated } }));
                    }}
                />
            </div>
          );
    }

    if (view === 'topic-list') {
        return (
            <div className="max-w-4xl mx-auto">
                 <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-bold text-slate-800">Topic Management</h2>
                    <button 
                        onClick={() => setIsAIMode(true)}
                        className="bg-purple-600 text-white px-4 py-2 rounded shadow hover:bg-purple-700 flex items-center gap-2"
                    >
                        <PlusCircle className="w-4 h-4" /> AI Generator
                    </button>
                 </div>
                 <div className="space-y-2">
                     {projectData.courseContent.topics.map((t, i) => (
                         <div key={t.id} className="p-4 bg-white border border-slate-200 rounded flex justify-between items-center hover:shadow-sm transition-shadow">
                             <span className="font-medium text-slate-700">{i + 1}. {t.title}</span>
                             <button 
                                onClick={() => setView({ type: 'topic-edit', id: t.id })}
                                className="text-blue-600 text-sm hover:underline"
                             >
                                Edit
                             </button>
                         </div>
                     ))}
                 </div>
            </div>
        )
    }

    if (view === 'assessment') {
      return (
        <AssessmentEditor 
          assessment={projectData.courseContent.assessment}
          onChange={(newAssessment) => {
            updateProjectData(p => ({
                ...p,
                courseContent: { ...p.courseContent, assessment: newAssessment }
            }));
          }}
        />
      );
    }

    if (view === 'metadata') {
        return (
            <div className="max-w-2xl mx-auto bg-white p-8 rounded shadow-sm border border-slate-200 space-y-4">
                <h2 className="text-2xl font-bold mb-6">Project Metadata</h2>
                <div>
                    <label className="block text-sm font-medium mb-1">Project Name</label>
                    <input 
                        type="text" 
                        value={projectData.project.name}
                        onChange={(e) => updateProjectData(p => ({ ...p, project: { ...p.project, name: e.target.value } }))}
                        className="w-full p-2 bg-white text-slate-900 border rounded"
                    />
                </div>
                <div>
                    <label className="block text-sm font-medium mb-1">Pass Mark</label>
                    <input 
                        type="number" 
                        value={projectData.courseContent.assessment.passMark}
                        readOnly // Edit in assessment engine
                        className="w-full p-2 border rounded bg-slate-100 text-slate-500 cursor-not-allowed"
                    />
                </div>
            </div>
        )
    }

    if (typeof view === 'object' && view.type === 'topic-edit') {
      const topic = projectData.courseContent.topics.find(t => t.id === view.id);
      if (topic) {
        return (
           <TopicEditor 
              topic={topic} 
              onChange={updateTopic} 
              assetsHandle={context.assetsHandle}
              onAssetCreate={handleAssetCreate}
           />
        );
      }
    }

    return <div>View Not Found</div>;
  };

  // Login / Load Screen
  if (!context) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
         <div className="bg-white p-10 rounded-xl shadow-xl max-w-lg w-full text-center space-y-6">
            <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <FolderOpen className="w-8 h-8" />
            </div>
            <h1 className="text-3xl font-bold text-slate-800">SCORM Architect Pro</h1>
            <p className="text-slate-500 text-sm">
                Open your project <strong>folder</strong>. The app will detect the <code>.scormproj</code> file and the <code>_assets</code> folder automatically.
            </p>
            
            <button 
                onClick={handleOpenFolder}
                className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg shadow-md transition-all flex items-center justify-center gap-2"
            >
                <FolderOpen className="w-5 h-5" />
                Open Project Folder
            </button>
            
            {error && (
                <div className="p-3 bg-red-50 text-red-600 text-sm rounded flex items-center gap-2 justify-center">
                    <AlertTriangle className="w-4 h-4" />
                    {error}
                </div>
            )}
            
            <p className="text-xs text-slate-400 mt-4">
              Note: This uses the File System Access API. Supported in Chrome, Edge, and Opera.
            </p>
         </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden font-sans">
      <Sidebar 
        project={context.projectData} 
        currentView={view} 
        onNavigate={setView}
        onSave={handleSave} 
      />
      
      <main className="flex-1 overflow-y-auto relative">
         <div className="p-8 pb-20">
           {renderContent()}
         </div>
      </main>

      {/* Floating Export Button if authenticated */}
      <div className="fixed bottom-6 right-6">
         <button
           onClick={handleExportScorm}
           disabled={isExporting}
           className="bg-slate-800 hover:bg-slate-700 text-white px-6 py-3 rounded-full shadow-xl flex items-center gap-3 font-semibold transition-all hover:scale-105"
         >
           {isExporting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
           Export SCORM Package
         </button>
      </div>

      {isAIMode && (
        <AIGeneratorModal 
          onClose={() => setIsAIMode(false)} 
          onTopicGenerated={addAITopic} 
        />
      )}
    </div>
  );
};

export default App;