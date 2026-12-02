/** @type {import('next').NextConfig} */
const nextConfig = {
    images: {
        remotePatterns: [
            {
                // Convex file storage for every deployment (dev, production, previews).
                protocol: 'https',
                hostname: '**.convex.cloud'
            },
            {
                protocol: 'https',
                hostname: 'img.clerk.com'
            },
            {
                protocol: 'https',
                hostname: 'img.freepik.com'
            }
        ]
    }
};

export default nextConfig;
