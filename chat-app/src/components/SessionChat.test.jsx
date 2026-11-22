import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { AuthContext } from "../context/Authcontext.jsx";
import SessionChat from "./SessionChat.jsx";

const sessionId = "0123456789abcdef01234567";
const ownerId = "aaaaaaaaaaaaaaaaaaaaaaaa";

const ownerSession = {
    session: {
        _id: sessionId,
        name: "Product planning",
        description: "Weekly",
        ownerId,
        status: "ACTIVE",
        joinPolicy: "INVITE_ONLY",
    },
    membership: { role: "OWNER", status: "ACTIVE" },
};

const renderSessionChat = (axios, socket = null) => render(
    <AuthContext.Provider value={{
        axios,
        authUser: { _id: ownerId, fullname: "Owner" },
        getCsrfToken: vi.fn().mockResolvedValue("csrf"),
        socket,
    }}>
        <SessionChat />
    </AuthContext.Provider>,
);

const response = (data) => Promise.resolve({ data });

describe("session collaboration panel", () => {
    it("shows session loading, participants and empty invitation/request states", async () => {
        let resolveMembers;
        const axios = {
            get: vi.fn((url) => {
                if (url === "/api/sessions") return response({ sessions: [ownerSession] });
                if (url.endsWith("/members")) {
                    return new Promise((resolve) => { resolveMembers = resolve; });
                }
                if (url.endsWith("/messages")) {
                    return response({ messages: [], page: { hasMore: false }, latestCursor: null });
                }
                if (url.endsWith("/ai/artifacts")) return response({ artifacts: [] });
                if (url.endsWith("/invitations")) return response({ invitations: [] });
                if (url.endsWith("/join-requests")) return response({ requests: [] });
                if (url.endsWith("/invitation-codes")) return response({ codes: [] });
                throw new Error(`Unexpected GET ${url}`);
            }),
        };
        renderSessionChat(axios);

        expect((await screen.findAllByText("Product planning")).length).toBeGreaterThan(0);
        expect(await screen.findByRole("status")).toHaveTextContent("Loading participants");
        resolveMembers({ data: { members: [{
            _id: "membership-1",
            userId: ownerId,
            fullname: "Owner",
            role: "OWNER",
            status: "ACTIVE",
        }] } });

        expect(await screen.findByText("Owner")).toBeInTheDocument();
        expect(screen.getByText("No invitations yet.")).toBeInTheDocument();
        expect(screen.getByText("No pending requests.")).toBeInTheDocument();
        expect(screen.getByText("No messages yet. Start the conversation.")).toBeInTheDocument();
    });

    it("shows a clear access error when the participant roster is forbidden", async () => {
        const axios = {
            get: vi.fn((url) => {
                if (url === "/api/sessions") return response({ sessions: [ownerSession] });
                if (url.endsWith("/members")) {
                    return Promise.reject({ response: { status: 403, data: { message: "Forbidden" } } });
                }
                if (url.endsWith("/messages")) {
                    return response({ messages: [], page: { hasMore: false }, latestCursor: null });
                }
                if (url.endsWith("/ai/artifacts")) return response({ artifacts: [] });
                if (url.endsWith("/invitations")) return response({ invitations: [] });
                if (url.endsWith("/join-requests")) return response({ requests: [] });
                if (url.endsWith("/invitation-codes")) return response({ codes: [] });
                throw new Error(`Unexpected GET ${url}`);
            }),
        };
        renderSessionChat(axios);

        expect(await screen.findByRole("alert")).toHaveTextContent("Your session access has changed");
        expect(screen.getByRole("button", { name: "Refresh session list" })).toBeInTheDocument();
    });

    it("submits an email invitation and shows its one-time link", async () => {
        const member = {
            _id: "membership-1",
            userId: ownerId,
            fullname: "Owner",
            role: "OWNER",
            status: "ACTIVE",
        };
        const axios = {
            get: vi.fn((url) => {
                if (url === "/api/sessions") return response({ sessions: [ownerSession] });
                if (url.endsWith("/members")) return response({ members: [member] });
                if (url.endsWith("/messages")) return response({ messages: [], page: { hasMore: false }, latestCursor: null });
                if (url.endsWith("/ai/artifacts")) return response({ artifacts: [] });
                if (url.endsWith("/invitations")) return response({ invitations: [] });
                if (url.endsWith("/join-requests")) return response({ requests: [] });
                if (url.endsWith("/invitation-codes")) return response({ codes: [] });
                throw new Error(`Unexpected GET ${url}`);
            }),
            post: vi.fn().mockResolvedValue({
                data: { token: "opaque-once-token", invitation: { _id: "invitation-1" } },
            }),
        };
        renderSessionChat(axios);

        await screen.findByText("No invitations yet.");
        fireEvent.change(screen.getByLabelText("Invite by email"), {
            target: { value: "new-participant@example.com" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Invite" }));

        expect(await screen.findByLabelText("Invitation link")).toHaveValue(
            `${window.location.origin}/invitations/opaque-once-token`,
        );
        expect(axios.post).toHaveBeenCalledWith(
            `/api/sessions/${sessionId}/invitations`,
            { email: "new-participant@example.com" },
            { headers: { "X-CSRF-Token": "csrf" } },
        );
    });

    it("generates and copies a single-use invitation code", async () => {
        const code = "ABCD-EFGH-JKLM-NPQR";
        const axios = {
            get: vi.fn((url) => {
                if (url === "/api/sessions") return response({ sessions: [ownerSession] });
                if (url.endsWith("/members")) return response({ members: [] });
                if (url.endsWith("/messages")) return response({ messages: [], page: { hasMore: false }, latestCursor: null });
                if (url.endsWith("/ai/artifacts")) return response({ artifacts: [] });
                if (url.endsWith("/invitations")) return response({ invitations: [] });
                if (url.endsWith("/join-requests")) return response({ requests: [] });
                if (url.endsWith("/invitation-codes")) return response({ codes: [] });
                throw new Error(`Unexpected GET ${url}`);
            }),
            post: vi.fn().mockResolvedValue({
                data: {
                    invitationCode: {
                        code,
                        _id: "code-1",
                        expiresAt: "2026-11-25T10:00:00.000Z",
                    },
                },
            }),
        };
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { writeText },
        });
        renderSessionChat(axios);

        fireEvent.click(await screen.findByRole("button", { name: "Generate code" }));
        expect(await screen.findByLabelText("Generated invitation code")).toHaveValue(code);
        expect(axios.post).toHaveBeenCalledWith(
            `/api/sessions/${sessionId}/invitation-codes`,
            { expiresInHours: 72 },
            { headers: { "X-CSRF-Token": "csrf" } },
        );
        fireEvent.click(screen.getByRole("button", { name: "Copy" }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(code));
        expect(screen.getByText(/single use/)).toBeInTheDocument();
    });

    it("redeems an invitation code and selects the granted session", async () => {
        const invitedSessionId = "aaaaaaaaaaaaaaaaaaaaaaaa";
        const invitedSession = {
            session: { ...ownerSession.session, _id: invitedSessionId, name: "Invited session" },
            membership: { role: "MEMBER", status: "ACTIVE" },
        };
        let sessionLoads = 0;
        const axios = {
            get: vi.fn((url) => {
                if (url === "/api/sessions") {
                    sessionLoads += 1;
                    return response({ sessions: sessionLoads === 1 ? [ownerSession] : [ownerSession, invitedSession] });
                }
                if (url.endsWith("/members")) return response({ members: [] });
                if (url.endsWith("/messages")) return response({ messages: [], page: { hasMore: false }, latestCursor: null });
                if (url.endsWith("/ai/artifacts")) return response({ artifacts: [] });
                if (url.endsWith("/invitations")) return response({ invitations: [] });
                if (url.endsWith("/join-requests")) return response({ requests: [] });
                if (url.endsWith("/invitation-codes")) return response({ codes: [] });
                throw new Error(`Unexpected GET ${url}`);
            }),
            post: vi.fn().mockResolvedValue({ data: { sessionId: invitedSessionId } }),
        };
        renderSessionChat(axios);

        fireEvent.change(await screen.findByLabelText("Enter invitation code"), {
            target: { value: "abcd-efgh-jklm-npqr" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Redeem code" }));

        await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
            "/api/invitation-codes/redeem",
            { code: "ABCD-EFGH-JKLM-NPQR" },
            { headers: { "X-CSRF-Token": "csrf" } },
        ));
        expect((await screen.findAllByText("Invited session")).length).toBeGreaterThan(0);
    });

    it("shows a clear error when an invitation code is invalid", async () => {
        const axios = {
            get: vi.fn((url) => {
                if (url === "/api/sessions") return response({ sessions: [ownerSession] });
                if (url.endsWith("/members")) return response({ members: [] });
                if (url.endsWith("/messages")) return response({ messages: [], page: { hasMore: false }, latestCursor: null });
                if (url.endsWith("/ai/artifacts")) return response({ artifacts: [] });
                if (url.endsWith("/invitations")) return response({ invitations: [] });
                if (url.endsWith("/join-requests")) return response({ requests: [] });
                if (url.endsWith("/invitation-codes")) return response({ codes: [] });
                throw new Error(`Unexpected GET ${url}`);
            }),
            post: vi.fn().mockRejectedValue({
                response: { status: 404, data: { message: "Invalid or expired invitation code" } },
            }),
        };
        renderSessionChat(axios);

        fireEvent.change(await screen.findByLabelText("Enter invitation code"), {
            target: { value: "invalid-code" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Redeem code" }));

        expect(await screen.findByText("Invalid or expired invitation code")).toBeInTheDocument();
    });

    it("immediately applies session end, member removal, and access revocation events", async () => {
        const otherMemberId = "bbbbbbbbbbbbbbbbbbbbbbbb";
        const handlers = new Map();
        const socket = {
            connected: false,
            on: vi.fn((event, handler) => handlers.set(event, handler)),
            off: vi.fn((event) => handlers.delete(event)),
            emit: vi.fn(),
        };
        const axios = {
            get: vi.fn((url) => {
                if (url === "/api/sessions") return response({ sessions: [ownerSession] });
                if (url.endsWith("/members")) {
                    return response({ members: [
                        {
                            _id: "membership-owner",
                            userId: ownerId,
                            fullname: "Owner",
                            role: "OWNER",
                            status: "ACTIVE",
                        },
                        {
                            _id: "membership-other",
                            userId: otherMemberId,
                            fullname: "Other participant",
                            role: "MEMBER",
                            status: "ACTIVE",
                        },
                    ] });
                }
                if (url.endsWith("/messages")) {
                    return response({ messages: [], page: { hasMore: false }, latestCursor: null });
                }
                if (url.endsWith("/ai/artifacts")) return response({ artifacts: [] });
                if (url.endsWith("/invitations")) return response({ invitations: [] });
                if (url.endsWith("/join-requests")) return response({ requests: [] });
                if (url.endsWith("/invitation-codes")) return response({ codes: [] });
                throw new Error(`Unexpected GET ${url}`);
            }),
        };
        renderSessionChat(axios, socket);
        expect(await screen.findByText("Other participant")).toBeInTheDocument();

        await act(async () => handlers.get("session:member-removed")({
            sessionId,
            userId: otherMemberId,
        }));
        expect(screen.queryByText("Other participant")).not.toBeInTheDocument();

        await act(async () => handlers.get("session:ended")({
            sessionId,
            status: "ENDED",
            endedAt: "2026-11-22T00:00:00.000Z",
        }));
        expect(screen.getByText(/This session has ended/)).toBeInTheDocument();

        await act(async () => handlers.get("session:access-revoked")({
            sessionId,
            userId: ownerId,
        }));
        expect(screen.getByRole("alert")).toHaveTextContent("access to this session has been revoked");
        expect(socket.emit).toHaveBeenCalledWith("session:unsubscribe", { sessionId });
    });
});
