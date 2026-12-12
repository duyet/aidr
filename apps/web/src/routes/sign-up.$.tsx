import { Card, CardContent } from "@aidr/ui";
import { createFileRoute } from "@tanstack/react-router";
import { useClerkModule } from "../lib/clerk-user";

export const Route = createFileRoute("/sign-up/$")({
  component: Page,
});

function Page() {
  const { mod } = useClerkModule();
  const SignUp = mod?.SignUp;

  return (
    <div className="flex min-h-[70vh] items-center justify-center py-12">
      <Card className="w-full max-w-md border-0 bg-transparent shadow-none">
        <CardContent className="flex justify-center p-6">
          {SignUp ? <SignUp /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
