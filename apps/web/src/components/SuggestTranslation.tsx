import { ErrorBoundary } from "@aidr/ui";
import { useHydrated } from "@tanstack/react-router";
import { useEffect } from "react";
import {
  type ClerkModule,
  hasClerkSessionCookie,
  useClerkModule,
} from "../lib/clerk-user";
import { signInHref } from "../lib/sign-in-href";
import { storyPath } from "../lib/slug";
import type { Lang } from "../lib/types";
import { SignInToSuggest } from "./suggest/SignInToSuggest";
import { SuggestFormGate } from "./suggest/SuggestForm";

export { SuggestionBadge } from "./suggest/SuggestionBadge";

export function SuggestTranslation(props: {
  itemId: string;
  lang: Lang;
  initialText?: string;
  suggestionAttempt?: number;
  onInitialTextConsumed?: () => void;
}) {
  return (
    <ErrorBoundary
      fallback={<SignInFallback itemId={props.itemId} lang={props.lang} />}
    >
      <SuggestTranslationInner {...props} />
    </ErrorBoundary>
  );
}

function SignInFallback({
  itemId,
  lang,
  initialText,
  suggestionAttempt,
}: {
  itemId: string;
  lang: Lang;
  initialText?: string;
  suggestionAttempt?: number;
}) {
  const hydrated = useHydrated();
  const offerLink = hydrated && !hasClerkSessionCookie(document.cookie);
  const href = signInHref(lang, storyPath({ id: itemId }, lang));
  const label = lang === "vi" ? "Đăng nhập để góp ý" : "Sign in to suggest";

  useEffect(() => {
    if (offerLink && initialText) window.location.assign(href);
  }, [offerLink, initialText, suggestionAttempt, href]);

  if (!offerLink) {
    return <span className="text-xs text-muted-foreground">{label}</span>;
  }
  return (
    <a
      href={href}
      className="text-xs text-accent underline underline-offset-2 hover:no-underline"
    >
      {label}
    </a>
  );
}

function SuggestTranslationInner({
  itemId,
  lang,
  initialText,
  suggestionAttempt,
  onInitialTextConsumed,
}: {
  itemId: string;
  lang: Lang;
  initialText?: string;
  suggestionAttempt?: number;
  onInitialTextConsumed?: () => void;
}) {
  const { mod, publishableKey } = useClerkModule();

  const hydrated = useHydrated();

  if (!publishableKey || !mod) {
    if (publishableKey && hydrated && hasClerkSessionCookie(document.cookie)) {
      return <PendingSuggest lang={lang} />;
    }
    return (
      <SignInFallback
        itemId={itemId}
        lang={lang}
        initialText={initialText}
        suggestionAttempt={suggestionAttempt}
      />
    );
  }

  return (
    <ClerkSuggest
      mod={mod}
      itemId={itemId}
      lang={lang}
      initialText={initialText}
      suggestionAttempt={suggestionAttempt}
      onInitialTextConsumed={onInitialTextConsumed}
    />
  );
}

function ClerkSuggest({
  mod,
  itemId,
  lang,
  initialText,
  suggestionAttempt,
  onInitialTextConsumed,
}: {
  mod: ClerkModule;
  itemId: string;
  lang: Lang;
  initialText?: string;
  suggestionAttempt?: number;
  onInitialTextConsumed?: () => void;
}) {
  const { useUser, useAuth, SignInButton, useClerk } = mod;
  const { isLoaded, userId } = useAuth();

  if (!isLoaded) return <PendingSuggest lang={lang} />;
  if (!userId) {
    return (
      <SignInToSuggest
        lang={lang}
        SignInButton={SignInButton}
        useClerk={useClerk}
        initialText={initialText}
        suggestionAttempt={suggestionAttempt}
      />
    );
  }
  return (
    <SuggestFormGate
      itemId={itemId}
      lang={lang}
      useUser={useUser}
      useAuth={useAuth}
      initialText={initialText}
      onInitialTextConsumed={onInitialTextConsumed}
    />
  );
}

function PendingSuggest({ lang }: { lang: Lang }) {
  return (
    <button type="button" disabled className="btn-link">
      {lang === "vi" ? "Góp ý chỉnh sửa" : "Suggest an edit"}
    </button>
  );
}
