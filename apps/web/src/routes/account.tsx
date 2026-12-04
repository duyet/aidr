import { Button, Card, CardContent } from "@aidr/ui";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useClerkModule } from "../lib/clerk-user";
import { useLang } from "../lib/lang-context";
import { PAGE_TITLE } from "../lib/page-style";
import { signInHref } from "../lib/sign-in-href";
import type { Lang } from "../lib/types";

const COPY: Record<
  Lang,
  { title: string; intro: string; signedOut: string; signIn: string }
> = {
  en: {
    title: "Your aidr.today account",
    intro:
      "This account is only for sending stories and translation fixes. Reading needs none. To delete it, open Security, then Delete account. The deletion is permanent.",
    signedOut: "Sign in to manage or delete your aidr.today account.",
    signIn: "Sign in",
  },
  vi: {
    title: "Tài khoản aidr.today của bạn",
    intro:
      "Tài khoản này chỉ dùng để gửi tin và góp ý bản dịch. Đọc tin không cần tài khoản. Để xóa, mở Bảo mật, rồi chọn Xóa tài khoản. Việc xóa là vĩnh viễn.",
    signedOut: "Đăng nhập để quản lý hoặc xóa tài khoản aidr.today của bạn.",
    signIn: "Đăng nhập",
  },
};

/** Private, language-neutral SSR page like /sign-in: Clerk's own
 *  <UserProfile> is the only place a reader can delete their account (the
 *  iPhone app links here, App Store guideline 5.1.1(v)). */
export const Route = createFileRoute("/account")({
  component: Page,
});

function Page() {
  const lang = useLang();
  const copy = COPY[lang];
  // <UserProfile> needs the provider the shared module mounts once loaded.
  const { mod } = useClerkModule();
  const UserProfile = mod?.UserProfile;
  const SignedIn = mod?.SignedIn;
  const SignedOut = mod?.SignedOut;

  return (
    <div className="news-content mx-auto max-w-3xl pt-5 pb-10">
      <h1 className={PAGE_TITLE}>{copy.title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{copy.intro}</p>
      {UserProfile && SignedIn && SignedOut ? (
        <>
          <SignedIn>
            <Card className="mt-6 border-0 bg-transparent shadow-none">
              <CardContent className="flex justify-center p-0">
                <UserProfile routing="hash" />
              </CardContent>
            </Card>
          </SignedIn>
          <SignedOut>
            <p className="mt-6 text-sm">{copy.signedOut}</p>
            <Button asChild className="mt-3">
              <Link
                to="/sign-in/$"
                params={{ _splat: "" }}
                search={{
                  lang,
                  redirect_url: `/account?lang=${lang}`,
                }}
              >
                {copy.signIn}
              </Link>
            </Button>
          </SignedOut>
        </>
      ) : (
        // Server render and the moments before Clerk loads: a plain link so the
        // page always has an action (same fallback as ContributeShell).
        <a
          href={signInHref(lang, `/account?lang=${lang}`)}
          className="btn-primary mt-6 inline-block"
        >
          {copy.signIn}
        </a>
      )}
    </div>
  );
}
