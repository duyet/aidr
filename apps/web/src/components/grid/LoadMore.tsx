import { ChevronDown, LoaderCircle } from "lucide-react";
import { Bi } from "../Bi";

export function LoadMore({
  loading,
  failed,
  onLoad,
}: {
  loading: boolean;
  failed: boolean;
  onLoad: () => void;
}) {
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
        disabled={loading}
        onClick={onLoad}
        className="btn-link"
      >
        <ChevronDown aria-hidden="true" />
        <Bi
          vi={failed ? "Thử lại" : "Xem thêm"}
          en={failed ? "Try again" : "Load more"}
          inline
        />
      </button>
    </div>
  );
}
