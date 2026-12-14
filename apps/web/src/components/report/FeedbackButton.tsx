import { type ReactElement, type ReactNode, useState } from "react";
import { useLang } from "../../lib/lang-context";
import { ReportSheet } from "./ReportSheet";

export function FeedbackButton({
  className,
  icon,
}: {
  className?: string;
  icon?: ReactNode;
}): ReactElement {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {icon}
        {lang === "vi" ? "Góp ý" : "Feedback"}
      </button>
      {open && <ReportSheet lang={lang} onClose={() => setOpen(false)} />}
    </>
  );
}
