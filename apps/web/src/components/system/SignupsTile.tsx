import { UserPlus } from "lucide-react";
import type { AccountCount } from "../../../worker/account-count.js";
import { useSystemData } from "../../lib/use-system-stats";
import { API } from "./endpoints";
import { StatTile } from "./StatTile";

export function SignupsTile() {
  const state = useSystemData<AccountCount>(API.accounts);

  if (state.data) {
    const { total, status } = state.data;
    if (status === "available" && total !== null) {
      return (
        <StatTile
          icon={UserPlus}
          label="Signups"
          value={String(total)}
          sublabel="Clerk accounts"
        />
      );
    }
    return (
      <UnavailableTile
        detail={
          status === "unconfigured"
            ? "Webhook not synced yet"
            : "Signup source could not be read"
        }
      />
    );
  }

  if (state.error) {
    return <UnavailableTile detail="Couldn't load signups" />;
  }
  return <StatTile icon={UserPlus} label="Signups" value={null} />;
}

function UnavailableTile({ detail }: { detail: string }) {
  return (
    <div role="status" aria-live="polite" className="h-full">
      <StatTile
        icon={UserPlus}
        label="Signups"
        value="Unavailable"
        numeric={false}
        sublabel={detail}
      />
    </div>
  );
}
