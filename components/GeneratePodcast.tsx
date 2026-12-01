import { GeneratePodcastProps } from "@/types";
import React, { useState } from "react";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { Button } from "./ui/button";
import { Loader } from "lucide-react";
import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { useToast } from "@/components/ui/use-toast";


const useGeneratePodcast = ({
  setAudio,
  voiceType,
  voicePrompt,
  audioStorageId,
  setAudioStorageId,
}: GeneratePodcastProps) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const { toast } = useToast();
  const getPodcastAudio = useAction(api.openai.generateAudioAction);

  const generatePodcast = async () => {
    // The previous audio stays (and stays valid) until a new one succeeds.
    setIsGenerating(true);

    if (!voiceType) {
      toast({
        title: "Please select an AI voice to generate a podcast",
      });
      return setIsGenerating(false);
    }

    if (!voicePrompt.trim()) {
      toast({
        title: "Please provide text to generate a podcast",
      });
      return setIsGenerating(false);
    }

    try {
      // The server stores the audio and deletes the previous attempt it replaces.
      const { storageId, url } = await getPodcastAudio({
        voice: voiceType,
        input: voicePrompt,
        replaces: audioStorageId ?? undefined,
      });

      setAudioStorageId(storageId);
      setAudio(url);
      setIsGenerating(false);
      toast({
        title: "Podcast generated successfully",
      });
      
    } catch (error) {
      console.log("Error in generatePodcast", error);
      toast({
        // ConvexError messages are written for users (e.g. "Text is too long").
        title:
          error instanceof ConvexError
            ? String(error.data)
            : "Error generating podcast",
        variant: "destructive",
      });
      setIsGenerating(false);
    }
  };

  return { isGenerating, generatePodcast };
};


const GeneratePodcast = (props: GeneratePodcastProps) => {
  const { isGenerating, generatePodcast } = useGeneratePodcast(props);

  return (
    <div>
      <div className="flex flex-col gap-2.5">
        <Label className="text-16 font-bold text-white-1">
          AI Prompt to generate Podcast
        </Label>
        <Textarea
          className="input-class font-light focus-visible:ring-offset-[--accent-color]"
          placeholder="Provide text to generate audio"
          rows={5}
          value={props.voicePrompt}
          onChange={(e) => props.setVoicePrompt(e.target.value)}
        />
      </div>
      <div className="mt-5 w-full max-w-[200px]">
        <Button
          type="button"
          className="text-16 bg-[--accent-color] py-4 font-bold text-white-1"
          onClick={generatePodcast}
          disabled={isGenerating}
        >
          {isGenerating ? (
            <>
              Generating
              <Loader size={20} className="animate-spin ml-2" />
            </>
          ) : (
            "Generate"
          )}
        </Button>
      </div>
      {props.audio && (
        <audio
          controls
          src={props.audio}
          autoPlay
          className="mt-5"
          onLoadedMetadata={(e) =>
            props.setAudioDuration(e.currentTarget.duration)
          }
        />
      )}
    </div>
  );
};

export default GeneratePodcast;
