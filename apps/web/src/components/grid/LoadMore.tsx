import { ChevronDown, LoaderCircle } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type ClerkModule,
  hasClerkSessionCookie,
  useClerkModule,
} from "../../lib/clerk-user";
import { signInHref, signUpHref } from "../../lib/sign-in-href";
import type { Lang } from "../../lib/types";
import { Bi } from "../Bi";

/** Whether the reader may load older days. `pending` is a session the Clerk
 * SDK has not confirmed yet. */
export type LoadAccess = "in" | "out" | "pending";

/**
 * Tells its child whether the visitor is signed in. Clerk is not mounted on
 * the home page for a visitor with no session cookie (see ClerkRootProvider),
 * so no module means signed out. With a session cookie the provider mounts
 * at hydration and `useAuth` answers.
 */
export function LoadAccessGate({
  children,
}: {
  children: (access: LoadAccess) => ReactNode;
}) {
  const { mod } = useClerkModule();
  // Read after mount: the server cannot see the cookie, and the first client
  // render must match the server's.
  const [hasSession, setHasSession] = useState(false);
  useEffect(() => {
    setHasSession(hasClerkSessionCookie(document.cookie));
  }, []);
  if (mod) return <SignedAccess mod={mod}>{children}</SignedAccess>;
  return <>{children(hasSession ? "pending" : "out")}</>;
}

/** Only mounted inside ClerkProvider, so `useAuth` is safe. */
function SignedAccess({
  mod,
  children,
}: {
  mod: ClerkModule;
  children: (access: LoadAccess) => ReactNode;
}) {
  const { isLoaded, isSignedIn } = mod.useAuth();
  return <>{children(!isLoaded ? "pending" : isSignedIn ? "in" : "out")}</>;
}

/** Shown when a signed-out visitor presses Load more. Links to the sign-in
 * and sign-up pages (Clerk's own forms) and returns here afterwards. */
function SignInPrompt({ lang }: { lang: Lang }) {
  const { preloadClerk } = useClerkModule();
  const ref = useRef<HTMLDivElement>(null);
  const back = `${window.location.pathname}${window.location.search}`;
  useEffect(() => ref.current?.focus(), []);
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label={
        lang === "vi" ? "Đăng nhập để xem tiếp" : "Sign in to read on"
      }
      className="flex w-full max-w-[520px] flex-col items-center gap-3 rounded-xl bg-muted px-6 py-5 text-center outline-none"
    >
      <p className="text-[14px] font-semibold text-foreground">
        <Bi
          vi="Đăng nhập để xem các ngày trước"
          en="Sign in to read earlier days"
          inline
        />
      </p>
      <p className="text-[12.5px] text-muted-foreground">
        <Bi
          vi="Hôm nay luôn mở cho mọi người. Tài khoản miễn phí."
          en="Today is open to everyone. An account is free."
          inline
        />
      </p>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <a
          href={signInHref(lang, back)}
          onPointerEnter={preloadClerk}
          onFocus={preloadClerk}
          className="btn-primary"
        >
          <Bi vi="Đăng nhập" en="Sign in" inline />
        </a>
        <a
          href={signUpHref(lang, back)}
          onPointerEnter={preloadClerk}
          onFocus={preloadClerk}
          className="btn-link"
        >
          <Bi vi="Tạo tài khoản" en="Create an account" inline />
        </a>
      </div>
    </section>
  );
}

/**
 * The "Load more" button under the feed. Signed in, a press loads one
 * earlier day. Signed out, it loads nothing and opens the sign-in prompt.
 */
export function LoadMore({
  access,
  lang,
  loading,
  failed,
  onLoad,
}: {
  access: LoadAccess;
  lang: Lang;
  loading: boolean;
  failed: boolean;
  onLoad: () => void;
}) {
  const [prompting, setPrompting] = useState(false);
  useEffect(() => {
    if (access === "in") setPrompting(false);
  }, [access]);

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      {loading && (
        <p
          role="status"
          className="flex items-center gap-2 text-[13px] text-muted-foreground"
        >
          <LoaderCircle
            aria-hidden="true"
            className="size-4 animate-spin motion-reduce:animate-none"
          />
          <Bi vi="Đang tải…" en="Loading…" inline />
        </p>
      )}
      {failed && (
        <p role="alert" className="text-[13px] text-muted-foreground">
          <Bi
            vi="Không tải được ngày trước."
            en="Couldn't load the earlier day."
            inline
          />
        </p>
      )}
      <button
        type="button"
        disabled={loading || access === "pending"}
        onClick={() => {
          if (access === "in") onLoad();
          else if (access === "out") setPrompting(true);
        }}
        className="btn-link"
      >
        <ChevronDown aria-hidden="true" />
        <Bi
          vi={failed ? "Thử lại" : "Xem thêm"}
          en={failed ? "Try again" : "Load more"}
          inline
        />
      </button>
      {prompting && access === "out" && <SignInPrompt lang={lang} />}
    </div>
  );
}
