"use client";

import { useAuth } from "@clerk/nextjs";
import { useQuery } from "convex/react";

import EmptyState from "@/components/EmptyState";
import LoaderSpinner from "@/components/LoaderSpinner";
import PodcastCard from "@/components/PodcastCard";
import ProfileCard from "@/components/ProfileCard";
import { api } from "@/convex/_generated/api";
import { ProfilePodcastProps } from "@/types";

// Public profile of any podcaster (the URL holds their Clerk user id).
const ProfilePage = ({ params }: { params: { profileId: string } }) => {
  const { profileId } = params;
  const { userId } = useAuth();
  const isOwnProfile = userId === profileId;

  const user = useQuery(api.users.getUserById, { clerkId: profileId });
  const podcastsData = useQuery(api.podcasts.getPodcastByAuthorId, {
    authorId: profileId,
  }) as ProfilePodcastProps | undefined;

  if (user === undefined || podcastsData === undefined) return <LoaderSpinner />;

  if (user === null) {
    return (
      <section className="mt-9 flex flex-col">
        <EmptyState
          title="This podcaster could not be found"
          buttonLink="/discover"
          buttonText="Discover podcasts"
        />
      </section>
    );
  }

  return (
    <section className="mt-9 flex flex-col">
      <h1 className="text-20 font-bold text-white-1 max-md:text-center">
        {isOwnProfile ? "My Profile" : "Podcaster Profile"}
      </h1>
      <div className="mt-6 flex flex-col gap-6 max-md:items-center md:flex-row">
        <ProfileCard
          profileId={profileId}
          podcastData={podcastsData}
          imageUrl={user.imageUrl || "/icons/profile.svg"}
          userFirstName={user.name}
        />
      </div>
      <section className="mt-9 flex flex-col gap-5">
        <h1 className="text-20 font-bold text-white-1">All Podcasts</h1>
        {podcastsData.podcasts.length > 0 ? (
          <div className="podcast_grid">
            {podcastsData.podcasts.slice(0, 20).map((podcast) => (
              <PodcastCard
                key={podcast._id}
                imgUrl={podcast.imageUrl!}
                title={podcast.podcastTitle!}
                description={podcast.podcastDescription}
                podcastId={podcast._id}
                views={podcast.views}
              />
            ))}
          </div>
        ) : isOwnProfile ? (
          <EmptyState
            title="You have not created any podcasts yet"
            buttonLink="/create-podcast"
            buttonText="Create Podcast"
          />
        ) : (
          <EmptyState title="This podcaster has not published any podcasts yet" />
        )}
      </section>
    </section>
  );
};

export default ProfilePage;
