import { useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { GenerateThumbnailProps } from "@/types";
import { Loader } from "lucide-react";
import { Input } from "./ui/input";
import Image from "next/image";
import Link from "next/link";
import { useToast } from "./ui/use-toast";
import { useAction, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useUploadFiles } from "@xixixao/uploadstuff/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { AI_CREDIT_COSTS } from "@/convex/aiConfig";
import { useAiCredits } from "@/lib/useAiCredits";
import {
  normalizeThumbnail,
  validateImageFile,
  validateThumbnailForUpload,
} from "@/lib/image";

const GenerateThumbnail = ({
  setImage,
  imageStorageId,
  setImageStorageId,
  image,
  imagePrompt,
  setImagePrompt,
}: GenerateThumbnailProps) => {
  const [isAiThumbnail, setIsAiThumbnail] = useState(false);
  const [isImageLoading, setIsImageLoading] = useState(false);
  const imageRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const generateUploadUrl = useMutation(api.files.generateUploadUrl);
  const { startUpload } = useUploadFiles(generateUploadUrl);
  const confirmImageUpload = useAction(api.files.confirmImageUpload);
  const handleGenerateThumbnail = useAction(api.openai.generateThumbnailAction);
  const { canAfford } = useAiCredits();
  const hasCredits = canAfford("thumbnail");

  // When a prompt is filled in (e.g. by the AI script writer), show the AI option.
  useEffect(() => {
    if (imagePrompt) setIsAiThumbnail(true);
  }, [imagePrompt]);

  const showError = (error: unknown, fallback: string) => {
    console.error(fallback, error);
    toast({
      // ConvexError messages are written for users (e.g. "Prompt is too long").
      title: error instanceof ConvexError ? String(error.data) : fallback,
      variant: "destructive",
    });
  };

  // The previous thumbnail stays visible (and valid) until a new one succeeds;
  // `replaces` lets the server delete the old one at that point.
  const setThumbnail = ({ storageId, url }: { storageId: Id<"_storage">; url: string }) => {
    setImageStorageId(storageId);
    setImage(url);
  };

  const generateImage = async () => {
    setIsImageLoading(true);

    try {
      // The server generates and stores the image (no client upload).
      setThumbnail(
        await handleGenerateThumbnail({
          prompt: imagePrompt,
          replaces: imageStorageId ?? undefined,
        })
      );
      toast({ title: "Thumbnail generated successfully" });
    } catch (error) {
      showError(error, "Error generating thumbnail");
    } finally {
      setIsImageLoading(false);
    }
  };

  const uploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();

    const file = e.target.files?.[0];
    e.target.value = ""; // allow choosing the same file again after an error
    if (!file) return; // picker was cancelled

    const invalidFile = validateImageFile(file);
    if (invalidFile) {
      toast({ title: invalidFile, variant: "destructive" });
      return;
    }

    setIsImageLoading(true);

    try {
      // Converted to JPEG/PNG if needed (see lib/image.ts), then re-checked.
      const thumbnail = await normalizeThumbnail(file);
      const invalidThumbnail = validateThumbnailForUpload(thumbnail);
      if (invalidThumbnail) {
        toast({ title: invalidThumbnail, variant: "destructive" });
        return;
      }

      const uploaded = await startUpload([thumbnail]);
      const { storageId } = uploaded[0].response as { storageId: Id<"_storage"> };

      // The server validates the uploaded file and deletes it if it is not allowed.
      setThumbnail(
        await confirmImageUpload({
          storageId,
          replaces: imageStorageId ?? undefined,
        })
      );
      toast({ title: "Thumbnail uploaded successfully" });
    } catch (error) {
      showError(error, "Error uploading thumbnail");
    } finally {
      setIsImageLoading(false);
    }
  };

  return (
    <>
      <div className="generate_thumbnail">
        <Button
          type="button"
          variant="plain"
          onClick={() => setIsAiThumbnail(true)}
          className={cn("", {
            "bg-black-6": isAiThumbnail,
          })}
        >
          Use AI to generate thumbnail
        </Button>
        <Button
          type="button"
          variant="plain"
          onClick={() => setIsAiThumbnail(false)}
          className={cn("", {
            "bg-black-6": !isAiThumbnail,
          })}
        >
          Upload custom image
        </Button>
      </div>
      {isAiThumbnail ? (
        <div className="flex flex-col gap-5">
          <div className="mt-5 flex flex-col gap-2.5">
            <Label className="text-16 font-bold text-white-1">
              AI Prompt to generate Thumbnail
            </Label>
            <Textarea
              className="input-class font-light focus-visible:ring-offset-[--accent-color]"
              placeholder="Provide text to generate thumbnail"
              rows={5}
              value={imagePrompt}
              onChange={(e) => setImagePrompt(e.target.value)}
            />
          </div>
          <div className="w-full max-w-[200px]">
            <Button
              type="button"
              className="text-16 bg-[--accent-color] py-4 font-bold text-white-1"
              onClick={generateImage}
              disabled={isImageLoading || !hasCredits}
            >
              {isImageLoading ? (
                <>
                  Generating
                  <Loader size={20} className="animate-spin ml-2" />
                </>
              ) : (
                "Generate"
              )}
            </Button>
            <p className="mt-2 text-12 text-gray-1">
              {hasCredits ? (
                `Uses ${AI_CREDIT_COSTS.thumbnail} AI credits`
              ) : (
                <>
                  You need {AI_CREDIT_COSTS.thumbnail} AI credits.{" "}
                  <Link href="/credits" className="font-semibold text-[--accent-color]">
                    Get more
                  </Link>
                </>
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="image_div" onClick={() => imageRef?.current?.click()}>
          <Input
            type="file"
            accept="image/*"
            className="hidden"
            ref={imageRef}
            onChange={(e) => uploadImage(e)}
          />
          {!isImageLoading ? (
            <Image
              src="/icons/upload-image.svg"
              width={40}
              height={40}
              alt="upload"
            />
          ) : (
            <div className="text-16 flex-center font-medium text-white-1">
              Uploading
              <Loader size={20} className="animate-spin ml-2" />
            </div>
          )}
          <div className="flex flex-col items-center gap-1">
            <h2 className="text-12 font-bold text-[--accent-color]">Click to upload</h2>
            <p className="text-12 font-normal text-gray-1">
              SVG, PNG, JPG, or GIF (max. 1080x1080px)
            </p>
          </div>
        </div>
      )}
      {image && (
        <div className="flex-center w-full">
          <Image
            src={image}
            width={200}
            height={200}
            className="mt-5"
            alt="thumbnail"
          />
        </div>
      )}
    </>
  );
};

export default GenerateThumbnail;
