import { createFileRoute } from "@tanstack/react-router";
import { Plug } from "lucide-react";
import { Bi } from "../components/Bi";
import { ExtLink } from "../components/mcp/ExtLink";
import { McpAnatomy } from "../components/mcp/McpAnatomy";
import {
  AdminClientSection,
  AuthSection,
  ClientsSection,
  ConnectSection,
  ReadToolsSection,
  ResourcesSection,
  RestSection,
  TrustSection,
} from "../components/mcp/McpSections";
import { headRouteInput } from "../lib/head-route";
import { PAGE_TITLE } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import { GITHUB_URL } from "../lib/site";

export const Route = createFileRoute("/mcp")({
  head: ({ match }) =>
    localizedPageHead({
      path: "/mcp",
      title:
        match.context.lang === "vi"
          ? "Máy chủ MCP để agent đọc tin AI | AI;DR"
          : "MCP server for AI news | AI;DR",
      description:
        match.context.lang === "vi"
          ? "Kết nối agent với AI;DR qua Model Context Protocol (MCP) để đọc bản tin AI đã xếp hạng và từng tin, không cần xác thực."
          : "Connect an agent to AI;DR over the Model Context Protocol (MCP) to read the ranked AI news digest and single stories, with no authentication.",
      lang: match.context.lang,
      route: headRouteInput(match),
    }),
  component: McpPage,
});

function McpPage() {
  return (
    <div className="pt-5 pb-10 max-sm:pt-4">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-muted text-muted-foreground">
          <Plug className="h-5 w-5" aria-hidden />
        </span>
        <h1 className={PAGE_TITLE}>
          <Bi en="MCP Server" vi="Máy chủ MCP" />
        </h1>
      </div>
      <p className="mt-2 max-w-3xl text-[15px] leading-[1.6] text-muted-foreground">
        <Bi
          en="Read ranked AI news over MCP with no authentication, and run the ingest pipeline as an operator. Implements the"
          vi="Đọc tin AI đã xếp hạng qua MCP mà không cần xác thực, và điều khiển pipeline ingest ở vai trò vận hành. Triển khai theo"
        />{" "}
        <ExtLink href="https://modelcontextprotocol.io">
          <Bi en="Model Context Protocol" vi="chuẩn Model Context Protocol" />
        </ExtLink>
        .
      </p>

      <McpAnatomy />

      <ConnectSection />
      <ClientsSection />
      <ReadToolsSection />
      <TrustSection />
      <ResourcesSection />
      <AuthSection />
      <AdminClientSection />
      <RestSection />

      <p className="mt-6 text-sm text-muted-foreground">
        <Bi en="Full API docs on" vi="Tài liệu API đầy đủ tại" />{" "}
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent underline underline-offset-2 hover:no-underline"
        >
          GitHub README
        </a>
        .
      </p>
    </div>
  );
}
