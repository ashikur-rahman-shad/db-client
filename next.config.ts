import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["pg", "pg-cursor", "mysql2", "oracledb"],
};

export default config;
