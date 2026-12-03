/** The general news categories. Jev picks one of these in a single choice
 * question, so this list stays within TypeSafe's ten-option limit. */
export const CORE_CATEGORIES = [
  "Models",
  "Regulation",
  "Products",
  "Agents",
  "Research",
  "Industry",
  "Infra",
  "Releases",
  "Chips",
  "Funding",
] as const;

/** Categories for the AI and data engineers who build with this news. Jev
 * asks for these in a second choice question that overrides the core pick. */
export const BUILDER_CATEGORIES = [
  "Tools",
  "Frameworks",
  "Data",
  "Open Source",
] as const;

export const CATEGORIES = [...CORE_CATEGORIES, ...BUILDER_CATEGORIES] as const;

export const CATEGORY_RULE =
  "Tie-breaks: a model of any license is Models. Anything sold to or used by developers (a coding assistant, its plan, features, or add-ons) is Tools, not Products; a library or SDK they build on is Frameworks; Products is for end-user apps. A company open-sourcing code, a toolkit, or a project is Open Source. Releases only when none of these fit.";

/** One line per category, shared by the chat rubric and Jev's choice
 * criteria so both scorers draw the same lines. */
export const CATEGORY_DEFINITIONS: Record<(typeof CATEGORIES)[number], string> =
  {
    Models:
      "a new or updated model, open or closed weights (LLM, image, video, speech, embedding), its benchmarks, pricing, or access",
    Regulation: "laws, policy, government action, and AI safety rules",
    Products:
      "a consumer or business AI app or feature for end users, not developers",
    Agents:
      "agent products, agent behavior, multi-agent systems, and agent incidents",
    Research: "papers, studies, and research findings",
    Industry:
      "company news: acquisitions, partnerships, people, earnings, lawsuits, and market moves",
    Infra:
      "cloud, data centers, inference serving, compute capacity, and outages",
    Releases:
      "a launch that fits no more specific category; prefer Models, Products, Tools, or Frameworks first",
    Chips: "AI chips, GPUs, accelerators, and the semiconductor supply chain",
    Funding: "funding rounds, valuations, IPOs, and investment deals",
    Tools:
      "developer tools: coding assistants, IDEs, CLIs, developer APIs, and agent harnesses such as Codex, Cursor, or Claude Code",
    Frameworks:
      "agent frameworks, SDKs, and libraries developers build with, such as LangGraph, CrewAI, Mastra, Pydantic AI, DSPy, LlamaIndex, Agents SDK, and MCP servers",
    Data: "data engineering for AI: vector databases, embeddings pipelines, ETL, warehouses and lakehouses, datasets, and retrieval (RAG) stacks",
    "Open Source":
      "an open-source code release, toolkit, or project where being open is the news; an open-weights model is still Models",
  };
