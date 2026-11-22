import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AuthContext } from "../context/Authcontext.jsx";
import NotificationCenter from "./NotificationCenter.jsx";

const inviteNotification = {
    _id: "notification-1",
    type: "SESSION_INVITATION",
    status: "PENDING",
    title: "Session invitation",
    message: "Owner invited you to Product planning",
    sessionId: "session-123",
    invitationId: "invitation-123",
    readAt: null,
    createdAt: "2026-11-22T10:00:00.000Z",
};

const response = (data) => Promise.resolve({ data });
const Location = () => {
    const location = useLocation();
    return <p>Session route: {location.state?.sessionId || "none"}</p>;
};

const renderCenter = ({ axios, socket = null } = {}) => render(
    <AuthContext.Provider value={{
        axios,
        socket,
        getCsrfToken: vi.fn().mockResolvedValue("csrf"),
    }}>
        <MemoryRouter initialEntries={["/"]}>
            <Routes>
                <Route path="/" element={<><NotificationCenter /><Location /></>} />
            </Routes>
        </MemoryRouter>
    </AuthContext.Provider>,
);

describe("in-app notification center", () => {
    it("loads notifications, displays unread count, and marks one as read", async () => {
        const axios = {
            get: vi.fn((url) => url === "/api/notifications"
                ? response({ notifications: [inviteNotification], unreadCount: 1, nextCursor: null })
                : Promise.reject(new Error(`Unexpected GET ${url}`))),
            patch: vi.fn().mockResolvedValue({
                data: { notification: { ...inviteNotification, readAt: "2026-11-22T11:00:00.000Z" } },
            }),
        };
        renderCenter({ axios });

        await screen.findByRole("button", { name: "Notifications, 1 unread" });
        fireEvent.click(screen.getByRole("button", { name: "Notifications, 1 unread" }));
        expect(await screen.findByText("Owner invited you to Product planning")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Mark Session invitation as read" }));
        await waitFor(() => expect(axios.patch).toHaveBeenCalledWith(
            "/api/notifications/notification-1/read",
            {},
            { headers: { "X-CSRF-Token": "csrf" } },
        ));
        expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
    });

    it("shows loading and empty states", async () => {
        let resolveList;
        const axios = {
            get: vi.fn().mockImplementation(() =>
                new Promise((resolve) => { resolveList = resolve; })),
        };
        renderCenter({ axios });
        fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
        expect(screen.getByRole("status")).toHaveTextContent("Loading notifications");
        await act(async () => resolveList({ data: { notifications: [], unreadCount: 0 } }));
        expect(await screen.findByText("You’re all caught up.")).toBeInTheDocument();
    });

    it("shows a recoverable error state", async () => {
        const axios = {
            get: vi.fn()
                .mockRejectedValueOnce({ response: { data: { message: "Notifications unavailable" } } })
                .mockResolvedValueOnce({ data: { notifications: [], unreadCount: 0 } }),
        };
        renderCenter({ axios });
        fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("Notifications unavailable");
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(await screen.findByText("You’re all caught up.")).toBeInTheDocument();
    });

    it("applies real-time notifications and accepts an invitation into its session", async () => {
        const handlers = new Map();
        const socket = {
            on: vi.fn((event, handler) => handlers.set(event, handler)),
            off: vi.fn((event) => handlers.delete(event)),
        };
        const axios = {
            get: vi.fn().mockResolvedValue({ data: { notifications: [], unreadCount: 0 } }),
            post: vi.fn().mockResolvedValue({
                data: {
                    membership: { sessionId: inviteNotification.sessionId },
                },
            }),
        };
        renderCenter({ axios, socket });
        await waitFor(() => expect(socket.on).toHaveBeenCalledWith("notification:new", expect.any(Function)));
        fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
        await act(async () => handlers.get("notification:new")(inviteNotification));

        expect(await screen.findByText(inviteNotification.message)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Accept" }));
        await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
            "/api/notifications/notification-1/accept",
            {},
            { headers: { "X-CSRF-Token": "csrf" } },
        ));
        expect(await screen.findByText("Session route: session-123")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
        await waitFor(() => {
            expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
        });
    });

    it("declines an invitation and updates it without navigating", async () => {
        const axios = {
            get: vi.fn().mockResolvedValue({
                data: { notifications: [inviteNotification], unreadCount: 1 },
            }),
            post: vi.fn().mockResolvedValue({
                data: {
                    notification: {
                        ...inviteNotification,
                        invitationStatus: "DECLINED",
                        readAt: "2026-11-22T11:00:00.000Z",
                    },
                },
            }),
        };
        renderCenter({ axios });

        await screen.findByRole("button", { name: "Notifications, 1 unread" });
        fireEvent.click(screen.getByRole("button", { name: "Notifications, 1 unread" }));
        fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
        await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
            "/api/notifications/notification-1/decline",
            {},
            { headers: { "X-CSRF-Token": "csrf" } },
        ));
        expect(screen.getByText("Session route: none")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
    });
});
