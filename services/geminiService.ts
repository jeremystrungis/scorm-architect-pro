import { GoogleGenAI } from "@google/genai";
import { Topic } from "../types";

export const generateTopicContent = async (
  apiKey: string,
  topicTitle: string,
  sourceText: string
): Promise<Partial<Topic>> => {
  const ai = new GoogleGenAI({ apiKey });

  const prompt = `
    Create a detailed e-learning topic based on the following source material.
    
    Topic Title: ${topicTitle}
    Source Material: ${sourceText}

    Output must be a valid JSON object matching this structure:
    {
      "content": "HTML string with <h2>Title</h2><p>Explanation...</p><ul><li>Points</li></ul>",
      "narration": "A script for a voiceover artist explaining this slide.",
      "imagePrompts": ["A detailed visual description for an AI image generator. Do not include text in the image description."],
      "knowledgeCheck": {
        "questions": [
           {
             "type": "multiple-choice" | "true-false",
             "question": "The question text",
             "options": ["Option A", "Option B", "Option C", "Option D"],
             "correctAnswer": "The exact string of the correct option",
             "feedback": {
               "correct": "Feedback for correct answer",
               "incorrect": "Feedback for incorrect answer"
             }
           }
        ]
      }
    }
    
    Generate 3 questions. Ensure strict JSON format.
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-latest',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      }
    });

    const text = response.text;
    if (!text) throw new Error("No response from AI");

    const data = JSON.parse(text);
    
    return {
        id: `topic-${Date.now()}`,
        title: topicTitle,
        duration: 5,
        imageKeywords: [],
        videoSearchTerms: [],
        media: [],
        ...data
    };

  } catch (error) {
    console.error("Gemini Generation Error:", error);
    throw error;
  }
};

export const generateImageFromPrompt = async (
  apiKey: string,
  prompt: string
): Promise<string> => {
  // Uses gemini-2.5-flash-image for generation
  const ai = new GoogleGenAI({ apiKey });
  
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [{ text: prompt }]
      },
      config: {
        imageConfig: {
          aspectRatio: "16:9",
          imageSize: "1K"
        }
      }
    });

    // The response logic for images in @google/genai:
    // Iterate parts to find the image
    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return part.inlineData.data; // Base64 string
      }
    }
    throw new Error("No image data returned from Gemini");

  } catch (error) {
    console.error("Gemini Image Gen Error:", error);
    throw error;
  }
};

export const transcribeAudioToVTT = async (
  apiKey: string,
  audioFile: File
): Promise<string> => {
  const ai = new GoogleGenAI({ apiKey });

  // Convert File to Base64
  const arrayBuffer = await audioFile.arrayBuffer();
  const base64Audio = btoa(
    new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
  );

  const prompt = `
    Listen to this audio and generate a WebVTT caption file for it.
    Strictly output ONLY the WebVTT content. 
    Format:
    WEBVTT

    00:00:00.000 --> 00:00:05.000
    [Text]
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-latest',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: audioFile.type,
              data: base64Audio
            }
          },
          { text: prompt }
        ]
      }
    });

    return response.text || "";
  } catch (error) {
    console.error("Gemini Transcription Error:", error);
    throw error;
  }
};
