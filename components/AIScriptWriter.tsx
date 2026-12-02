"use client";

import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { Loader, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { api } from "@/convex/_generated/api";
import {
  AI_CREDIT_COSTS,
  MAX_TOPIC_LENGTH,
  MIN_TOPIC_LENGTH,
  SCRIPT_LENGTHS,
  SCRIPT_TONES,
} from "@/convex/aiConfig";
import type { ScriptLength, ScriptTone } from "@/convex/aiConfig";
import type { GeneratedScript } from "@/convex/scriptWriter";
import { useAiCredits } from "@/lib/useAiCredits";
import { cn } from "@/lib/utils";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { useToast } from "./ui/use-toast";

const selectTriggerClass =
  "text-16 w-full border-none bg-black-1 text-gray-1 focus-visible:ring-offset-[--accent-color]";
const selectContentClass =
  "text-16 border-none bg-black-1 font-bold text-white-1 focus:ring-[--accent-color]";

interface AIScriptWriterProps {
  onGenerated: (result: GeneratedScript) => void;
}

// Writes the script, title, description, tags and thumbnail prompt from a topic.
const AIScriptWriter = ({ onGenerated }: AIScriptWriterProps) => {
  const [topic, setTopic] = useState("");
  const [tone, setTone] = useState<ScriptTone>("casual");
  const [length, setLength] = useState<ScriptLength>("medium");
  const [isWriting, setIsWriting] = useState(false);
  const writeScript = useAction(api.scriptWriter.writeScript);
  const { canAfford } = useAiCredits();
  const { toast } = useToast();

  const cost = AI_CREDIT_COSTS.script;
  const hasCredits = canAfford("script");

  const handleWrite = async () => {
    if (topic.trim().length < MIN_TOPIC_LENGTH) {
      toast({ title: "Please describe your topic in a few words" });
      return;
    }

    setIsWriting(true);
    try {
      onGenerated(await writeScript({ topic, tone, length }));
      toast({ title: "Script and details are ready. Review and edit them below." });
    } catch (error) {
      console.error("Error writing script", error);
      toast({
        // ConvexError messages are written for users (e.g. "Not enough AI credits").
        title: error instanceof ConvexError ? String(error.data) : "Error writing script",
        variant: "destructive",
      });
    } finally {
      setIsWriting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 rounded-xl border border-black-6 p-5">
      <div className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-18 font-bold text-white-1">
          <Sparkles size={18} className="text-[--accent-color]" aria-hidden="true" />
          Write with AI
        </h2>
        <p className="text-14 text-white-3">
          Describe a topic and AI writes the script, title, description, tags and
          thumbnail prompt. You can edit everything afterwards.
        </p>
      </div>

      <div className="flex flex-col gap-2.5">
        <Label htmlFor="ai-topic" className="text-16 font-bold text-white-1">
          Topic
        </Label>
        <Input
          id="ai-topic"
          className="input-class focus-visible:ring-offset-[--accent-color]"
          placeholder="e.g. The history of tea in Sri Lanka"
          value={topic}
          maxLength={MAX_TOPIC_LENGTH}
          onChange={(e) => setTopic(e.target.value)}
        />
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-2.5">
          <Label className="text-16 font-bold text-white-1">Tone</Label>
          <Select value={tone} onValueChange={(value) => setTone(value as ScriptTone)}>
            <SelectTrigger className={cn(selectTriggerClass, "capitalize")}>
              <SelectValue placeholder="Select tone" />
            </SelectTrigger>
            <SelectContent className={selectContentClass}>
              {SCRIPT_TONES.map((option) => (
                <SelectItem
                  key={option}
                  value={option}
                  className="capitalize focus:bg-[--accent-color]"
                >
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2.5">
          <Label className="text-16 font-bold text-white-1">Length</Label>
          <Select value={length} onValueChange={(value) => setLength(value as ScriptLength)}>
            <SelectTrigger className={selectTriggerClass}>
              <SelectValue placeholder="Select length" />
            </SelectTrigger>
            <SelectContent className={selectContentClass}>
              {(Object.keys(SCRIPT_LENGTHS) as ScriptLength[]).map((option) => (
                <SelectItem key={option} value={option} className="focus:bg-[--accent-color]">
                  {SCRIPT_LENGTHS[option].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Button
          type="button"
          className="text-16 w-full max-w-[200px] bg-[--accent-color] py-4 font-bold text-white-1"
          onClick={handleWrite}
          disabled={isWriting || !hasCredits}
        >
          {isWriting ? (
            <>
              Writing
              <Loader size={20} className="animate-spin ml-2" />
            </>
          ) : (
            "Write script"
          )}
        </Button>
        <p className="text-12 text-gray-1">
          {hasCredits ? (
            `Uses ${cost} AI credit`
          ) : (
            <>
              You need {cost} AI credit.{" "}
              <Link href="/credits" className="font-semibold text-[--accent-color]">
                Get more credits
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
};

export default AIScriptWriter;
