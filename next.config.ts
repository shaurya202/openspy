import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The app token file is optional. When it is committed, these includes
  // copy it into each serverless function that calls getAppToken().
  outputFileTracingIncludes: {
    "/": ["./publik-app-token.txt"],
    "/api/locate": ["./publik-app-token.txt"],
    "/api/publik/status": ["./publik-app-token.txt"],
    "/api/publik/settings": ["./publik-app-token.txt"],
    "/api/publik/telemetry": ["./publik-app-token.txt"],
    "/api/publik/models": ["./publik-app-token.txt"],
  },
};

export default nextConfig;
