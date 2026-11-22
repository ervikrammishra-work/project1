import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { useContext } from "react";
import { describe, expect, it, vi } from "vitest";
import { AuthContext } from "./Authcontext.jsx";
import { ChatContext, ChatProvider } from "./ChatContext.jsx";

const ChatHarness = () => {
    const chat = useContext(ChatContext);
    return (
        <>
            <button type="button" onClick={() => chat.setSelectedUser({ _id: "recipient-1" })}>
                Select recipient
            </button>
            <button type="button" onClick={() => void chat.sendMessage({ text: "retry me" })}>
                Send message
            </button>
        </>
    );
};

describe("direct message retries", () => {
    it("reuses the client message ID after an ambiguous failed request", async () => {
        const requestBodies = [];
        const axios = {
            post: vi.fn(async (_url, body) => {
                requestBodies.push(body);
                if (requestBodies.length === 1) throw new Error("temporary network failure");
                return {
                    data: {
                        success: true,
                        newMessage: { _id: "message-1", ...body },
                    },
                };
            }),
        };
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

        render(
            <AuthContext.Provider value={{
                axios,
                socket: null,
                getCsrfToken: vi.fn().mockResolvedValue("csrf"),
            }}>
                <ChatProvider>
                    <ChatHarness />
                </ChatProvider>
            </AuthContext.Provider>,
        );

        fireEvent.click(screen.getByRole("button", { name: "Select recipient" }));
        fireEvent.click(screen.getByRole("button", { name: "Send message" }));
        await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(1));
        fireEvent.click(screen.getByRole("button", { name: "Send message" }));
        await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));

        expect(requestBodies[0].clientMessageId).toBeTruthy();
        expect(requestBodies[1].clientMessageId).toBe(requestBodies[0].clientMessageId);
        consoleError.mockRestore();
    });
});
