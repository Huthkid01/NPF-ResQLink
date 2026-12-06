import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useAuthStore } from "../../lib/auth-store";
import { formatWhen } from "../../lib/format";

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  channel: string;
  deliveryStatus?: string;
  failureReason?: string | null;
};

export function NotificationMenu() {
  const [open, setOpen] = useState(false);
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["notifications"],
    enabled: Boolean(user),
    queryFn: () => api<{ data: NotificationRow[] }>("/api/v1/notifications"),
    refetchInterval: 20_000,
  });
  const markRead = useMutation({
    mutationFn: (id: string) => api(`/api/v1/notifications/${id}/read`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });
  const unread = query.data?.data.filter((item) => !item.readAt).length ?? 0;
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={panelRef}>
      <button type="button" className="text-sm text-ink" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Alerts{unread > 0 ? ` (${unread})` : ""}
      </button>
      {open ? (
        <div className="absolute right-0 top-8 z-20 w-80 border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="text-sm font-medium">Notifications</p>
            <button
              type="button"
              className="text-xs text-blue"
              onClick={() => {
                void api("/api/v1/notifications/read-all", { method: "POST" }).then(() =>
                  queryClient.invalidateQueries({ queryKey: ["notifications"] }),
                );
              }}
            >
              Mark all read
            </button>
          </div>
          <ul className="max-h-80 overflow-auto">
            {(query.data?.data ?? []).length === 0 ? <li className="px-3 py-4 text-sm text-muted">No notifications.</li> : null}
            {query.data?.data.map((item) => (
              <li key={item.id} className="border-b border-line px-3 py-2">
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => {
                    if (!item.readAt) markRead.mutate(item.id);
                  }}
                >
                  <p className={`text-sm ${item.readAt ? "text-muted" : "font-medium text-ink"}`}>{item.title}</p>
                  <p className="text-xs text-muted">{item.body}</p>
                  <p className="mt-1 text-xs text-muted">
                    {formatWhen(item.createdAt)} · {item.deliveryStatus === "failed" ? item.failureReason ?? "Not sent" : item.channel === "in_app" ? "Dashboard alert" : item.channel}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
