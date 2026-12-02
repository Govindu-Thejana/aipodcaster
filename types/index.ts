/* eslint-disable no-unused-vars */

import { Dispatch, SetStateAction } from "react";

import { Id } from "@/convex/_generated/dataModel";

export interface EmptyStateProps {
    title: string;
    search?: boolean;
    buttonText?: string;
    buttonLink?: string;
}

export interface TopPodcastersProps {
    _id: Id<"users">;
    _creationTime: number;
    imageUrl: string;
    clerkId: string;
    name: string;
    podcast: {
        podcastTitle: string;
        podcastId: Id<"podcasts">;
    }[];
    totalPodcasts: number;
}

export interface PodcastProps {
    _id: Id<"podcasts">;
    _creationTime: number;
    audioStorageId: Id<"_storage"> | null;
    user: Id<"users">;
    podcastTitle: string;
    podcastDescription: string;
    audioUrl: string | null;
    imageUrl: string | null;
    imageStorageId: Id<"_storage"> | null;
    author: string;
    authorId: string;
    authorImageUrl: string;
    voicePrompt: string;
    imagePrompt: string | null;
    voiceType: string;
    audioDuration: number;
    views: number;
    tags?: string[];
}

export interface ProfilePodcastProps {
    podcasts: PodcastProps[];
    listeners: number;
}

export interface GeneratePodcastProps {
    voiceType: string;
    setAudio: Dispatch<SetStateAction<string>>;
    audio: string;
    audioStorageId: Id<"_storage"> | null;
    setAudioStorageId: Dispatch<SetStateAction<Id<"_storage"> | null>>;
    voicePrompt: string;
    setVoicePrompt: Dispatch<SetStateAction<string>>;
    setAudioDuration: Dispatch<SetStateAction<number>>;
}

export interface GenerateThumbnailProps {
    setImage: Dispatch<SetStateAction<string>>;
    imageStorageId: Id<"_storage"> | null;
    setImageStorageId: Dispatch<SetStateAction<Id<"_storage"> | null>>;
    image: string;
    imagePrompt: string;
    setImagePrompt: Dispatch<SetStateAction<string>>;
}

export interface LatestPodcastCardProps {
    imgUrl: string;
    title: string;
    duration: number;
    index: number;
    audioUrl: string;
    author: string;
    views: number;
    creationTime: number;
    podcastId: Id<"podcasts">;
}

export interface PodcastDetailPlayerProps {
    audioUrl: string;
    podcastTitle: string;
    author: string;
    isOwner: boolean;
    imageUrl: string;
    podcastId: Id<"podcasts">;
    authorImageUrl: string;
    authorId: string;
    views:number;
}

export interface AudioProps {
    title: string;
    audioUrl: string;
    author: string;
    imageUrl: string;
    podcastId: string;
}

export interface AudioContextType {
    audio: AudioProps | undefined;
    setAudio: React.Dispatch<React.SetStateAction<AudioProps | undefined>>;
}

export interface PodcastCardProps {
    imgUrl: string;
    title: string;
    description: string;
    podcastId: Id<"podcasts">;
    views: number;
}

export interface CarouselProps {
    fansLikeDetail: TopPodcastersProps[];
}

export interface ProfileCardProps {
    profileId:string;
    podcastData: ProfilePodcastProps;
    imageUrl: string;
    userFirstName: string;
}

export type UseDotButtonType = {
    selectedIndex: number;
    scrollSnaps: number[];
    onDotButtonClick: (index: number) => void;
};