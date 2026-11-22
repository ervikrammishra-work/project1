import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { AuthContext } from "../context/Authcontext.jsx";

const mergeNotifications = (current, incoming) => {
    const byId = new Map(current.map((item) => [item._id, item]));
    incoming.forEach((item) => byId.set(item._id, { ...byId.get(item._id), ...item }));
    return [...byId.values()].sort((left, right) =>
        new Date(right.createdAt) - new Date(left.createdAt));
};

const NotificationCenter = ({ onInvitationAccepted }) => {
    const { axios, getCsrfToken, socket } = useContext(AuthContext);
    const navigate = useNavigate();
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [nextPage, setNextPage] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState("");
    const [open, setOpen] = useState(false);
    const [actingId, setActingId] = useState("");
    const notificationIndex = useRef(new Map());

    const fetchNotifications = useCallback(async (page) => {
        const { data } = await axios.get("/api/notifications", {
            params: { limit: 20, page },
        });
        for (const notification of data.notifications ?? []) {
            notificationIndex.current.set(notification._id, notification);
        }
        setNotifications((current) => page > 1
            ? mergeNotifications(current, data.notifications ?? [])
            : data.notifications ?? []);
        const pageNumber = Number(data.page ?? page);
        const pageSize = Number(data.limit ?? 20);
        setNextPage(
            data.nextPage
            ?? (Number.isFinite(data.total) && data.total > pageNumber * pageSize
                ? pageNumber + 1
                : null),
        );
        if (Number.isInteger(data.unreadCount)) setUnreadCount(data.unreadCount);
    }, [axios]);

    const refresh = useCallback(async () => {
        setError("");
        setLoading(true);
        try {
            await fetchNotifications(1);
        } catch (requestError) {
            setError(requestError.response?.data?.message || "Unable to load notifications.");
        } finally {
            setLoading(false);
        }
    }, [fetchNotifications]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    useEffect(() => {
        if (!socket) return undefined;
        const onNewNotification = (notification) => {
            if (!notification?._id) return;
            const existing = notificationIndex.current.get(notification._id);
            notificationIndex.current.set(notification._id, notification);
            setNotifications((current) => mergeNotifications(current, [notification]));
            if (!existing && !notification.readAt) setUnreadCount((current) => current + 1);
        };
        const onNotificationUpdated = (notification) => {
            if (!notification?._id) return;
            const previous = notificationIndex.current.get(notification._id);
            notificationIndex.current.set(notification._id, {
                ...previous,
                ...notification,
            });
            setNotifications((current) => mergeNotifications(current, [notification]));
            if (Number.isInteger(notification.unreadCount)) {
                setUnreadCount(notification.unreadCount);
            } else if (!previous?.readAt && notification.readAt) {
                setUnreadCount((current) => Math.max(0, current - 1));
            }
        };
        const onInvitationAccepted = (event) => {
            if (!event?.invitationId) return;
            setNotifications((current) => current.map((item) => (
                item.invitationId === event.invitationId
                    ? {
                        ...item,
                        invitationStatus: "ACCEPTED",
                        readAt: item.readAt ?? new Date().toISOString(),
                    }
                    : item
            )));
            toast.success("A session invitation was accepted");
        };
        const onInvitationDeclined = (event) => {
            if (!event?.invitationId) return;
            setNotifications((current) => current.map((item) => (
                item.invitationId === event.invitationId
                    ? {
                        ...item,
                        invitationStatus: "DECLINED",
                        readAt: item.readAt ?? new Date().toISOString(),
                    }
                    : item
            )));
            toast("A session invitation was declined");
        };
        socket.on("notification:new", onNewNotification);
        socket.on("notification:updated", onNotificationUpdated);
        socket.on("session:invitation-accepted", onInvitationAccepted);
        socket.on("session:invitation-declined", onInvitationDeclined);
        return () => {
            socket.off("notification:new", onNewNotification);
            socket.off("notification:updated", onNotificationUpdated);
            socket.off("session:invitation-accepted", onInvitationAccepted);
            socket.off("session:invitation-declined", onInvitationDeclined);
        };
    }, [socket]);

    const markRead = async (notification) => {
        if (notification.readAt) return;
        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.patch(
                `/api/notifications/${notification._id}/read`,
                {},
                { headers: { "X-CSRF-Token": csrfToken } },
            );
            const previouslyUnread = !notificationIndex.current.get(notification._id)?.readAt;
            if (data.notification) {
                notificationIndex.current.set(notification._id, data.notification);
                setNotifications((current) => mergeNotifications(current, [data.notification]));
            } else {
                notificationIndex.current.set(notification._id, {
                    ...notification,
                    readAt: new Date().toISOString(),
                });
                setNotifications((current) => current.map((item) =>
                    item._id === notification._id
                        ? { ...item, readAt: new Date().toISOString() }
                        : item));
            }
            if (previouslyUnread) {
                setUnreadCount((current) => Math.max(0, current - 1));
            }
        } catch (requestError) {
            toast.error(requestError.response?.data?.message || "Unable to mark notification as read.");
        }
    };

    const markAllRead = async () => {
        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.post(
                "/api/notifications/read-all",
                {},
                { headers: { "X-CSRF-Token": csrfToken } },
            );
            const readAt = new Date().toISOString();
            notificationIndex.current.forEach((item, id) => {
                notificationIndex.current.set(id, { ...item, readAt: item.readAt ?? readAt });
            });
            setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? readAt })));
            setUnreadCount(data.unreadCount ?? 0);
        } catch (requestError) {
            toast.error(requestError.response?.data?.message || "Unable to mark notifications as read.");
        }
    };

    const respondToInvitation = async (notification, action) => {
        setActingId(notification._id);
        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.post(
                `/api/notifications/${notification._id}/${action}`,
                {},
                { headers: { "X-CSRF-Token": csrfToken } },
            );
            const updated = data.notification ?? {
                ...notification,
                invitationStatus: action === "accept" ? "ACCEPTED" : "DECLINED",
                readAt: notification.readAt ?? new Date().toISOString(),
            };
            const previouslyUnread = !notificationIndex.current.get(notification._id)?.readAt;
            notificationIndex.current.set(notification._id, updated);
            setNotifications((current) => mergeNotifications(current, [updated]));
            if (previouslyUnread) setUnreadCount((current) => Math.max(0, current - 1));
            if (action === "accept") {
                const sessionId = data.membership?.sessionId ?? notification.sessionId;
                toast.success("Invitation accepted");
                setOpen(false);
                onInvitationAccepted?.();
                navigate("/", { state: { sessionId } });
            } else {
                toast.success("Invitation declined");
            }
        } catch (requestError) {
            toast.error(requestError.response?.data?.message || "Unable to process invitation.");
        } finally {
            setActingId("");
        }
    };

    const loadMore = async () => {
        if (!nextPage || loadingMore) return;
        setLoadingMore(true);
        try {
            await fetchNotifications(nextPage);
        } catch (requestError) {
            setError(requestError.response?.data?.message || "Unable to load more notifications.");
        } finally {
            setLoadingMore(false);
        }
    };

    return (
        <div className="relative">
            <button
                type="button"
                aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                className="relative rounded-lg bg-gray-800/80 px-3 py-2 text-sm text-gray-200 hover:bg-gray-700"
            >
                <svg
                    aria-hidden="true"
                    className="inline-block h-4 w-4 align-[-2px]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"
                    />
                </svg>
                <span className="ml-2">Notifications</span>
                {unreadCount > 0 && (
                    <span className="ml-2 rounded-full bg-violet-600 px-2 py-0.5 text-xs text-white">
                        {unreadCount}
                    </span>
                )}
            </button>
            {open && (
                <section
                    aria-label="Notifications"
                    className="absolute right-0 top-full z-50 mt-2 max-h-[75vh] w-[min(92vw,24rem)] overflow-y-auto rounded-xl border border-gray-700 bg-gray-900 p-3 text-white shadow-2xl"
                >
                    <div className="flex items-center justify-between gap-3 border-b border-gray-700 pb-2">
                        <h2 className="font-semibold">Notifications</h2>
                        {unreadCount > 0 && (
                            <button type="button" onClick={() => void markAllRead()} className="text-xs text-violet-300 hover:text-violet-200">
                                Mark all read
                            </button>
                        )}
                    </div>
                    {loading ? (
                        <p role="status" className="p-4 text-sm text-gray-400">Loading notifications…</p>
                    ) : error ? (
                        <div className="p-4 text-sm text-red-300">
                            <p role="alert">{error}</p>
                            <button type="button" onClick={() => void refresh()} className="mt-2 underline">Retry</button>
                        </div>
                    ) : notifications.length === 0 ? (
                        <p className="p-4 text-sm text-gray-400">You’re all caught up.</p>
                    ) : (
                        <ul className="divide-y divide-gray-800">
                            {notifications.map((notification) => {
                                const invitationPending = notification.type === "SESSION_INVITATION"
                                    && (notification.invitationStatus ?? notification.status) === "PENDING";
                                return (
                                    <li
                                        key={notification._id}
                                        className={`py-3 ${notification.readAt ? "opacity-75" : "bg-violet-950/20"}`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <p className={`text-sm ${notification.readAt ? "font-normal" : "font-semibold"}`}>
                                                    {notification.title}
                                                </p>
                                                <p className="mt-1 text-xs text-gray-300">{notification.message}</p>
                                                <time className="mt-1 block text-[11px] text-gray-500" dateTime={notification.createdAt}>
                                                    {new Date(notification.createdAt).toLocaleString()}
                                                </time>
                                            </div>
                                            {!notification.readAt && (
                                                <button
                                                    type="button"
                                                    aria-label={`Mark ${notification.title} as read`}
                                                    onClick={() => void markRead(notification)}
                                                    className="shrink-0 text-xs text-violet-300"
                                                >
                                                    Mark read
                                                </button>
                                            )}
                                        </div>
                                        {invitationPending && (
                                            <div className="mt-3 flex gap-2">
                                                <button
                                                    type="button"
                                                    disabled={actingId === notification._id}
                                                    onClick={() => void respondToInvitation(notification, "accept")}
                                                    className="rounded bg-violet-700 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                                                >
                                                    Accept
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={actingId === notification._id}
                                                    onClick={() => void respondToInvitation(notification, "decline")}
                                                    className="rounded bg-gray-800 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                                                >
                                                    Decline
                                                </button>
                                            </div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {nextPage && !loading && !error && (
                        <button
                            type="button"
                            disabled={loadingMore}
                            onClick={() => void loadMore()}
                            className="mt-3 w-full rounded bg-gray-800 px-3 py-2 text-xs disabled:opacity-50"
                        >
                            {loadingMore ? "Loading…" : "Load more"}
                        </button>
                    )}
                </section>
            )}
        </div>
    );
};

export default NotificationCenter;
