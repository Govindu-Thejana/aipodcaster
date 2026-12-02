"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import GeneratePodcast from "@/components/GeneratePodcast";
import { Loader } from "lucide-react";
import { Id } from "@/convex/_generated/dataModel";
import { useToast } from "@/components/ui/use-toast";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { AI_VOICES, getVoicePreviewUrl, MAX_TAGS, normalizeTags } from "@/convex/aiConfig";
import type { AiVoice } from "@/convex/aiConfig";
import type { GeneratedScript } from "@/convex/scriptWriter";
import { useRouter } from "next/navigation";
import GenerateThumbnail from "@/components/GenerateThumbnail";
import AIScriptWriter from "@/components/AIScriptWriter";
import AiCreditsBadge from "@/components/AiCreditsBadge";

const formSchema = z.object({
  podcastTitle: z.string().min(2),
  podcastDescription: z.string().min(2),
});

const CreatePodcast = () => {
  const router = useRouter();
  const [imagePrompt, setImagePrompt] = useState("");
  const [imageStorageId, setImageStorageId] = useState<Id<"_storage"> | null>(
    null
  );
  const [imageUrl, setImageUrl] = useState("");

  const [audioUrl, setAudioUrl] = useState("");
  const [audioStorageId, setAudioStorageId] = useState<Id<"_storage"> | null>(
    null
  );
  const [audioDuration, setAudioDuration] = useState(0);

  const [voiceType, setVoiceType] = useState<AiVoice | null>(null);
  const [voicePrompt, setVoicePrompt] = useState("");
  const [tags, setTags] = useState(""); // comma-separated

  const [isSubmitting, setIsSubmitting] = useState(false);

  const createPodcast = useMutation(api.podcasts.createPodcast);

  const { toast } = useToast();
  // 1. Define your form.
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      podcastTitle: "",
      podcastDescription: "",
    },
  });

  async function onSubmit(data: z.infer<typeof formSchema>) {
    try {
      setIsSubmitting(true);
      if (!audioUrl || !imageUrl || !audioStorageId || !imageStorageId || !voiceType) {
        // toast({
        //   title: "Please generate audio and image",
        // });
        setIsSubmitting(false);
        throw new Error("Please generate audio and image");
      }

      // Audio/image URLs and the initial view count are set on the server.
      await createPodcast({
        podcastTitle: data.podcastTitle,
        podcastDescription: data.podcastDescription,
        voiceType,
        imagePrompt,
        voicePrompt,
        audioDuration,
        audioStorageId,
        imageStorageId,
        tags: normalizeTags(tags.split(",")),
      });
      toast({ title: "Podcast created" });
      setIsSubmitting(false);
      router.push("/");
    } catch (error) {
      console.log(error);
      toast({
        title:
          error instanceof ConvexError
            ? String(error.data)
            : error instanceof Error
              ? error.message
              : "Error creating podcast",
        variant: "destructive",
      });
      setIsSubmitting(false);
    }
  }

  // Fills the form with the AI-written script and details (all remain editable).
  const handleScriptGenerated = (result: GeneratedScript) => {
    const options = { shouldValidate: true, shouldDirty: true };
    form.setValue("podcastTitle", result.title, options);
    form.setValue("podcastDescription", result.description, options);
    setVoicePrompt(result.script);
    setImagePrompt(result.thumbnailPrompt);
    setTags(result.tags.join(", "));
  };

  return (
    <section className="mt-10 flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-20 font-bold text-white-1">Create Podcast</h1>
        <AiCreditsBadge />
      </div>

      <div className="mt-8">
        <AIScriptWriter onGenerated={handleScriptGenerated} />
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="mt-12 flex w-full flex-col"
        >
          <div className="flex flex-col gap-[30px] border-b border-black-5 pb-10">
            <FormField
              control={form.control}
              name="podcastTitle"
              render={({ field }) => (
                <FormItem className="flex flex-col gap-2.5">
                  <FormLabel className="text-16 font-bold text-white-1">
                    Title
                  </FormLabel>
                  <FormControl>
                    <Input
                      className="input-class focus-visible:ring-offset-[--accent-color]"
                      placeholder="AIPodcastr Pro"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="text-white-1" />
                </FormItem>
              )}
            />

            <div className="flex flex-col gap-2.5">
              <Label className="text-16 font-bold text-white-1">
                Select AI Voice
              </Label>

              <Select onValueChange={(value) => setVoiceType(value as AiVoice)}>
                <SelectTrigger
                  className={cn(
                    "text-16 w-full border-none bg-black-1 text-gray-1 focus-visible:ring-offset-[--accent-color]"
                  )}
                >
                  <SelectValue
                    placeholder="Select AI Voice"
                    className="placeholder:text-gray-1 "
                  />
                </SelectTrigger>
                <SelectContent className="text-16 border-none bg-black-1 font-bold text-white-1 focus:ring-[--accent-color]">
                  {AI_VOICES.map((voice) => (
                    <SelectItem
                      key={voice.id}
                      value={voice.id}
                      className="focus:bg-[--accent-color]"
                    >
                      {voice.id}
                      <span className="font-normal text-white-3"> · {voice.style}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
                {voiceType && (
                  <audio
                    src={getVoicePreviewUrl(voiceType)}
                    autoPlay
                    className="hidden"
                  />
                )}
              </Select>
            </div>

            <FormField
              control={form.control}
              name="podcastDescription"
              render={({ field }) => (
                <FormItem className="flex flex-col gap-2.5">
                  <FormLabel className="text-16 font-bold text-white-1">
                    Description
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      className="input-class focus-visible:ring-offset-[--accent-color]"
                      placeholder="Write a short podcast description"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="text-white-1" />
                </FormItem>
              )}
            />

            <div className="flex flex-col gap-2.5">
              <Label htmlFor="podcast-tags" className="text-16 font-bold text-white-1">
                Tags
              </Label>
              <Input
                id="podcast-tags"
                className="input-class focus-visible:ring-offset-[--accent-color]"
                placeholder="e.g. technology, ai, future"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
              />
              <p className="text-12 text-gray-1">
                Optional. Up to {MAX_TAGS} tags, separated by commas.
              </p>
            </div>
          </div>
          <div className="flex flex-col pt-10">
            <GeneratePodcast
              audioStorageId={audioStorageId}
              setAudioStorageId={setAudioStorageId}
              setAudio={setAudioUrl}
              voiceType={voiceType!}
              audio={audioUrl}
              voicePrompt={voicePrompt}
              setVoicePrompt={setVoicePrompt}
              setAudioDuration={setAudioDuration}
            />

            <GenerateThumbnail
              setImage={setImageUrl}
              imageStorageId={imageStorageId}
              setImageStorageId={setImageStorageId}
              image={imageUrl}
              imagePrompt={imagePrompt}
              setImagePrompt={setImagePrompt}
            />

            <div className="mt-10 w-full">
              <Button
                type="submit"
                className="text-16 w-full bg-[--accent-color] py-4 font-extrabold text-white-1 transition-all duration-500 hover:bg-black-1"
              >
                {isSubmitting ? (
                  <>
                    Submitting...
                    <Loader size={20} className="animate-spin ml-2" />
                  </>
                ) : (
                  "Submit & Publish Podcast"
                )}
              </Button>
            </div>
          </div>
        </form>
      </Form>
    </section>
  );
};

export default CreatePodcast;
