import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AuthContext } from "../context/Authcontext.jsx";
import InvitationAcceptPage from "./InvitationAcceptPage.jsx";

const AcceptedLocation = () => {
    const location = useLocation();
    return <p>Selected session: {location.state?.sessionId || "none"}</p>;
};

const renderInvitation = ({ authUser = null, authLoading = false, axios = {} } = {}) => render(
    <AuthContext.Provider value={{
        authUser,
        authLoading,
        axios,
        getCsrfToken: vi.fn().mockResolvedValue("csrf"),
    }}>
        <MemoryRouter initialEntries={["/invitations/one-time-token"]}>
            <Routes>
                <Route path="/invitations/:token" element={<InvitationAcceptPage />} />
                <Route path="/" element={<AcceptedLocation />} />
                <Route path="/login" element={<p>Login page</p>} />
            </Routes>
        </MemoryRouter>
    </AuthContext.Provider>,
);

describe("invitation acceptance", () => {
    it("shows the authentication loading state before offering sign-in", () => {
        renderInvitation({ authLoading: true });
        expect(screen.getByRole("status")).toHaveTextContent("Checking your sign-in");
    });

    it("preserves a sign-in prompt for unauthenticated visitors", () => {
        renderInvitation();
        expect(screen.getByRole("button", { name: "Sign in to accept" })).toBeInTheDocument();
    });

    it("shows an actionable expired-invitation message", async () => {
        const axios = {
            post: vi.fn().mockRejectedValue({ response: { status: 410 } }),
        };
        renderInvitation({
            authUser: { email: "invitee@example.com" },
            axios,
        });
        fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("invitation has expired");
    });

    it("accepts an invitation and navigates to the granted session", async () => {
        const axios = {
            post: vi.fn().mockResolvedValue({
                data: { membership: { sessionId: "session-123" } },
            }),
        };
        renderInvitation({
            authUser: { email: "invitee@example.com" },
            axios,
        });
        fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));
        await waitFor(() => expect(screen.getByText("Selected session: session-123")).toBeInTheDocument());
        expect(axios.post).toHaveBeenCalledWith(
            "/api/invitations/one-time-token/accept",
            {},
            { headers: { "X-CSRF-Token": "csrf" } },
        );
    });
});
