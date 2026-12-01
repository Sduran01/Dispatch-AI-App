import { PackageIcon, TruckIcon, UserIcon, XIcon } from "lucide-react";

import type { DocType, Document } from "@/lib/api/types";
import { DOC_TYPE_LABELS, DOC_TYPE_STYLES, LINK_STYLES, linkKind } from "@/lib/documents";
import { cn } from "@/lib/utils";

type Link = Document["links"][number];

const LINK_ICONS = { load: PackageIcon, driver: UserIcon, truck: TruckIcon };

const TAG = "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

export function DocTypeTag({ docType }: { docType: DocType }) {
  return <span className={cn(TAG, DOC_TYPE_STYLES[docType])}>{DOC_TYPE_LABELS[docType]}</span>;
}

/** A record the document is attached to; with `onDetach`, it has a remove button. */
export function LinkTag({ link, onDetach }: { link: Link; onDetach?: () => void }) {
  const kind = linkKind(link);
  const Icon = LINK_ICONS[kind];
  return (
    <span className={cn(TAG, LINK_STYLES[kind], onDetach && "pr-0.5")} data-testid="link-tag">
      <Icon className="size-3" />
      {link.label}
      {onDetach && (
        <button
          type="button"
          onClick={onDetach}
          aria-label={`Detach from ${link.label}`}
          className="ml-0.5 rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
        >
          <XIcon className="size-3" />
        </button>
      )}
    </span>
  );
}

