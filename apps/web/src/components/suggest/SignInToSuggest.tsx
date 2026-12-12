import { useEffect, useRef } from "react";
import type { Lang } from "../../lib/types";

const SIGN_IN_MODAL = ".cl-modalContent, .cl-modalBackdrop";

function signInModalOpen(): boolean {
  return document.querySelector(SIGN_IN_MODAL) !== null;
}

export function SignInToSuggest({
  lang,
  SignInButton,
  useClerk,
  initialText,
  suggestionAttempt = 0,
}: {
  lang: Lang;
  SignInButton: any;
  useClerk: any;
  initialText?: string;
  suggestionAttempt?: number;
  onInitialTextConsumed?: () => void;
}) {
  const clerk = useClerk();
  const promptedFor = useRef<string | null>(null);
  const calledAttempt = useRef<number | null>(null);

  useEffect(() => {
    if (!initialText) return;

    const remember = () => {
      promptedFor.current = initialText;
    };
    const forget = () => {
      if (promptedFor.current === initialText) promptedFor.current = null;
    };

    if (!signInModalOpen()) forget();

    if (signInModalOpen()) {
      remember();
      calledAttempt.current = suggestionAttempt;
    } else if (
      promptedFor.current !== initialText &&
      calledAttempt.current !== suggestionAttempt
    ) {
      if (!clerk || typeof clerk.openSignIn !== "function") return;
      try {
        clerk.openSignIn({});
      } catch {
        return;
      }
      calledAttempt.current = suggestionAttempt;
      if (signInModalOpen()) remember();
    }

    const observer = new MutationObserver(() => {
      if (signInModalOpen()) {
        remember();
        return;
      }
      forget();
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
    return () => observer.disconnect();
  }, [initialText, suggestionAttempt, clerk]);

  const label = lang === "vi" ? "Đăng nhập để góp ý" : "Sign in to suggest";

  if (!SignInButton) {
    return (
      <button
        type="button"
        onClick={() => {
          try {
            clerk?.openSignIn?.({});
          } catch {}
        }}
        className="btn-link"
      >
        {label}
      </button>
    );
  }

  return (
    <SignInButton mode="modal">
      <button type="button" className="btn-link">
        {label}
      </button>
    </SignInButton>
  );
}
