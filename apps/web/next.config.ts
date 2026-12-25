import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Permite compilar en otra carpeta sin tocar la que usa el servicio en marcha.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
