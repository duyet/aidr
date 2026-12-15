import {
  ArrowUpCircle,
  Atom,
  Brain,
  ChartLine,
  CircleDollarSign,
  Code,
  Cpu,
  Database,
  Landmark,
  Layers,
  type LucideIcon,
  Newspaper,
  Package,
  Scale,
  Server,
  Sparkles,
  Wrench,
} from "lucide-react";
import { topicStyle } from "../lib/topic";

// Same keys as iOS TopicGlyph.symbol. Unknown topics use newspaper.
const ICONS = new Map<string, LucideIcon>([
  ["models", Brain],
  ["regulation", Landmark],
  ["products", Package],
  ["agents", Sparkles],
  ["research", Atom],
  ["industry", ChartLine],
  ["legal", Scale],
  ["infra", Server],
  ["releases", ArrowUpCircle],
  ["chips", Cpu],
  ["funding", CircleDollarSign],
  ["tools", Wrench],
  ["frameworks", Layers],
  ["data", Database],
  ["open source", Code],
]);

export function CategoryIcon({ name }: { name: string }) {
  const Icon = ICONS.get(name.trim().toLowerCase()) ?? Newspaper;
  return (
    <Icon
      aria-hidden
      className="category-icon size-3.5 shrink-0"
      style={topicStyle(name)}
    />
  );
}
