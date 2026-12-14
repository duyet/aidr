import { ChevronDown, LoaderCircle } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { track } from "../../lib/analytics/track";
import {
  type ClerkModule,
  hasClerkSessionCookie,
  useClerkModule,
} from "../../lib/clerk-user";
import { signInHref, signUpHref } from "../../lib/sign-in-href";
import type { Lang } from "../../lib/types";
import { Bi } from "../Bi";

export type LoadAccess = "in" | "out" | "pending";

export function LoadAccessGate({
  children,
}: {
  children: (access: LoadAccess) => ReactNode;
}) {
  const { mod } = useClerkModule();
  const [hasSession, setHasSession] = useState(false);
  useEffect(() => {
    setHasSession(hasClerkSessionCookie(document.cookie));
  }, []);
  if (mod) return <SignedAccess mod={mod}>{children}</SignedAccess>;
  return <>{children(hasSession ? "pending" : "out")}</>;
}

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

export function SignInPrompt({
  lang,
  from,
}: {
  lang: Lang;
  from: "grid" | "list";
}) {
  const { preloadClerk } = useClerkModule();
  const ref = useRef<HTMLDivElement>(null);
  const back = `${window.location.pathname}${window.location.search}`;
  useEffect(() => {
    ref.current?.focus();
    track("older_days_gated", { from });
  }, [from]);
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
      {prompting && access === "out" && (
        <SignInPrompt lang={lang} from="grid" />
      )}
    </div>
  );
}
