import { Button } from "@aidr/ui";
import { Link, useRouterState } from "@tanstack/react-router";
import { UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { track } from "../../lib/analytics/track";
import { type ClerkModule, useClerkModule } from "../../lib/clerk-user";
import { useLang } from "../../lib/lang-context";
import { withLang } from "../../lib/locale-url";
import { sameOriginReturnPath } from "../../lib/sign-in-href";

export function HeaderAuth({
  avatarSize = "size-7",
  stacked = false,
  onSignIn,
}: {
  avatarSize?: string;
  stacked?: boolean;
  onSignIn?: () => void;
}) {
  const navigationLang = useLang();
  const { mod, preloadClerk } = useClerkModule();
  const here = useRouterState({ select: (s) => s.location.href });
  const back = sameOriginReturnPath(here);
  const search = back
    ? { lang: navigationLang, redirect_url: back }
    : { lang: navigationLang };
  const onClick = () => {
    track("nav_click", {
      to: "/sign-in",
      placement: stacked ? "phone_menu" : "header",
    });
    onSignIn?.();
  };
  const signIn = stacked ? (
    <Button variant="outline" size="lg" className="w-full" asChild>
      <Link
        to="/sign-in/$"
        params={{ _splat: "" }}
        search={search}
        rel="nofollow"
        onClick={onClick}
        onPointerEnter={preloadClerk}
        onFocus={preloadClerk}
      >
        Sign in
      </Link>
    </Button>
  ) : (
    <Link
      to="/sign-in/$"
      params={{ _splat: "" }}
      search={search}
      rel="nofollow"
      onClick={onClick}
      onPointerEnter={preloadClerk}
      onFocus={preloadClerk}
      aria-label="Sign in"
      title="Sign in"
      className={`${avatarSize} inline-flex shrink-0 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50`}
    >
      <UserRound className="size-[60%]" aria-hidden />
    </Link>
  );
  if (!mod) return signIn;
  const avatar = (
    <SignedInAvatar mod={mod} avatarSize={avatarSize} fallback={signIn} />
  );
  return stacked ? (
    avatar
  ) : (
    <span
      className={`${avatarSize} inline-flex shrink-0 items-center justify-center`}
    >
      {avatar}
    </span>
  );
}

function SignedInAvatar({
  mod,
  avatarSize,
  fallback,
}: {
  mod: ClerkModule;
  avatarSize: string;
  fallback: ReactNode;
}) {
  const navigationLang = useLang();
  const { isLoaded, isSignedIn } = mod.useAuth();
  if (!isLoaded || !isSignedIn) return fallback;
  return (
    <mod.UserButton
      appearance={{ elements: { avatarBox: avatarSize } }}
      signInUrl={withLang("/sign-in", navigationLang)}
    />
  );
}
