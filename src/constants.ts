import os from "node:os";
import path from "node:path";

export const VERSION = "0.4.0";
export const DEFAULT_API_URL = "https://lpad.ekddigital.com";

export const CONFIG_DIR =
  process.env.LPAD_CONFIG_DIR ??
  (process.env.XDG_CONFIG_HOME
    ? path.join(process.env.XDG_CONFIG_HOME, "lpad")
    : path.join(os.homedir(), ".config", "lpad"));

export const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");
