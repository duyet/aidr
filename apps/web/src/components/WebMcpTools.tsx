import { useEffect } from "react";
import { registerWebmcpTools } from "../lib/webmcp";

export function WebMcpTools() {
  useEffect(() => {
    registerWebmcpTools();
  }, []);
  return null;
}
