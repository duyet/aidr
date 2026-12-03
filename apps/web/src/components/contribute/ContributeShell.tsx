import { ErrorBoundary } from "@aidr/ui";
import { Link } from "@tanstack/react-router";
import { Send } from "lucide-react";
import { useClerkModule } from "../../lib/clerk-user";
import { useLang } from "../../lib/lang-context";
import { withLang } from "../../lib/locale-url";
import { PAGE_TITLE } from "../../lib/page-style";
import { signInHref } from "../../lib/sign-in-href";
import { SITE_URL, SUBMIT_EMAIL } from "../../lib/site";
import { SubmitGate } from "../submit/SubmitGate";

export function ContributeShell({
  mode,
  initialUrl,
}: {
  mode: "list" | "new";
  initialUrl?: string;
}) {
  const lang = useLang();
  const { mod, publishableKey } = useClerkModule();
  const vi = lang === "vi";
  // Clerk's SDK loads after first paint. Until it does, a real link to the
  // sign-in page (back to this page, with any received link) beats plain text.
  const here = withLang(
    mode === "new" ? "/contribute/new" : "/contribute",
    lang
  );
  const returnTo = initialUrl
    ? `${here}&url=${encodeURIComponent(initialUrl)}`
    : here;
  const signInFallback = (
    <div className="space-y-3">
      {initialUrl ? (
        <p className="break-all text-sm text-muted-foreground">
          {vi ? "Liên kết đã nhận: " : "Link received: "}
          <span className="text-foreground">{initialUrl}</span>
        </p>
      ) : null}
      <a href={signInHref(lang, returnTo)} className="btn-primary">
        {vi ? "Đăng nhập để gửi bài" : "Sign in to submit"}
      </a>
    </div>
  );

  return (
    <div className="pt-5 pb-10 max-sm:pt-4">
      <h1 className={`flex items-center gap-2.5 ${PAGE_TITLE}`}>
        <Send className="size-5 shrink-0 text-accent" aria-hidden />
        {mode === "new"
          ? lang === "vi"
            ? "Gửi bài viết"
            : "Submit a story"
          : lang === "vi"
            ? "Đóng góp"
            : "Contribute"}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {vi
          ? "Chia sẻ một bài viết. Nếu bạn là AI, hãy đọc "
          : "Share an AI story. If you are AI, please read "}
        <a href={`${SITE_URL}/llms.txt`} className="underline">
          llms.txt
        </a>
        .
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {lang === "vi"
          ? "Bạn cũng có thể đóng góp qua email: gửi hoặc chuyển tiếp một bài viết, hay trả lời bất kỳ email nào của AI;DR, từ địa chỉ đã xác minh tới "
          : "You can also contribute by email: send or forward a story, or reply to any AI;DR email, from your verified address to "}
        <a href={`mailto:${SUBMIT_EMAIL}`} className="underline">
          {SUBMIT_EMAIL}
        </a>
        .{" "}
        <Link
          to="/contribute"
          search={{ lang }}
          hash="contribute-email"
          className="underline"
        >
          {lang === "vi" ? "Quản lý địa chỉ email" : "Manage your addresses"}
        </Link>
      </p>

      <div className="mt-6">
        <ErrorBoundary fallback={signInFallback}>
          {!publishableKey || !mod ? (
            signInFallback
          ) : (
            // No own <ClerkProvider> — __root.tsx mounts the single
            // app-wide one; a second provider crashes the whole page.
            <>
              <mod.SignedOut>
                <ErrorBoundary fallback={signInFallback}>
                  <mod.SignInButton mode="modal">
                    <button type="button" className="btn-primary">
                      {lang === "vi"
                        ? "Đăng nhập để gửi bài"
                        : "Sign in to submit"}
                    </button>
                  </mod.SignInButton>
                </ErrorBoundary>
              </mod.SignedOut>
              <mod.SignedIn>
                <SubmitGate
                  useUser={mod.useUser}
                  useAuth={mod.useAuth}
                  mode={mode}
                  initialUrl={initialUrl}
                />
              </mod.SignedIn>
            </>
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}
