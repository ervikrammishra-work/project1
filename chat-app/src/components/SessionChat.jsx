import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { AuthContext } from "../context/Authcontext.jsx";

const PAGE_SIZE = 30;

const mergeMessages = (current, incoming, prepend = false) => {
    const seen = new Set(current.map((message) => message._id));
    const additions = incoming.filter((message) => !seen.has(message._id));
    return prepend ? [...additions, ...current] : [...current, ...additions];
};

const messageTime = (value) => new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
});

const renderAiArtifact = (artifact) => {
    const content = artifact.content;
    if (artifact.type === "SUMMARY") {
        return (
            <>
                <p>{content.summary}</p>
                {content.keyPoints.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pl-5">
                        {content.keyPoints.map((point, index) => <li key={`${index}-${point}`}>{point}</li>)}
                    </ul>
                )}
            </>
        );
    }
    if (artifact.type === "MEETING_NOTES") {
        return (
            <div className="space-y-4">
                <section>
                    <h5 className="font-medium text-gray-200">Topics</h5>
                    {content.topics.length
                        ? content.topics.map((item, index) => (
                            <div key={`${index}-${item.topic}`} className="mt-2">
                                <p className="font-medium">{item.topic}</p>
                                <p className="text-gray-300">{item.discussion}</p>
                            </div>
                        ))
                        : <p className="mt-1 text-gray-400">No topics identified.</p>}
                </section>
                <AiEvidenceList
                    title="Explicit decisions"
                    items={content.explicitDecisions}
                    label={(item) => item.decision}
                />
                <AiEvidenceList
                    title="Explicit action items"
                    items={content.explicitActionItems}
                    label={(item) => `${item.task}${item.owner ? ` — ${item.owner}` : ""}${item.dueDate ? ` · ${item.dueDate}` : ""}`}
                />
                <AiSuggestions suggestions={content.suggestions} />
            </div>
        );
    }
    if (artifact.type === "ACTION_ITEMS") {
        return (
            <div className="space-y-4">
                <AiEvidenceList
                    title="Explicit action items"
                    items={content.items}
                    label={(item) => `${item.task}${item.owner ? ` — ${item.owner}` : ""}${item.dueDate ? ` · ${item.dueDate}` : ""}`}
                />
                <AiSuggestions suggestions={content.suggestions} />
            </div>
        );
    }
    if (artifact.type === "DECISIONS") {
        return (
            <div className="space-y-4">
                <AiEvidenceList
                    title="Explicit decisions"
                    items={content.decisions}
                    label={(item) => item.decision}
                />
                <AiSuggestions suggestions={content.suggestions} />
            </div>
        );
    }
    return (
        <div>
            <p>{content.answer}</p>
            {content.evidence.length > 0 && (
                <div className="mt-3 space-y-2">
                    <h5 className="font-medium text-gray-200">Conversation evidence</h5>
                    {content.evidence.map((item) => (
                        <blockquote
                            key={`${item.messageId}-${item.quote}`}
                            className="border-l-2 border-violet-400 pl-3 text-gray-300"
                        >
                            “{item.quote}”
                        </blockquote>
                    ))}
                </div>
            )}
        </div>
    );
};

const AiEvidenceList = ({ title, items, label }) => (
    <section>
        <h5 className="font-medium text-gray-200">{title}</h5>
        {items.length
            ? items.map((item, index) => (
                <div key={`${index}-${label(item)}`} className="mt-2">
                    <p>{label(item)}</p>
                    <p className="text-xs text-gray-400">Evidence: “{item.evidence}”</p>
                </div>
            ))
            : <p className="mt-1 text-gray-400">None identified in the conversation.</p>}
    </section>
);

const AiSuggestions = ({ suggestions }) => suggestions.length > 0 && (
    <section>
        <h5 className="font-medium text-amber-200">Suggestions, not agreed outcomes</h5>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-gray-300">
            {suggestions.map((suggestion, index) => (
                <li key={`${index}-${suggestion}`}>{suggestion}</li>
            ))}
        </ul>
    </section>
);

const SessionChat = ({ initialSessionId = "" }) => {
    const { axios, getCsrfToken, socket, authUser } = useContext(AuthContext);
    const [sessions, setSessions] = useState([]);
    const [selectedSessionId, setSelectedSessionId] = useState("");
    const [messages, setMessages] = useState([]);
    const [messageInput, setMessageInput] = useState("");
    const [sessionName, setSessionName] = useState("");
    const [joinPolicy, setJoinPolicy] = useState("INVITE_ONLY");
    const [joinSessionId, setJoinSessionId] = useState("");
    const [invitationCodeInput, setInvitationCodeInput] = useState("");
    const [redeemingCode, setRedeemingCode] = useState(false);
    const [invitationCodes, setInvitationCodes] = useState([]);
    const [generatedCode, setGeneratedCode] = useState(null);
    const [codeExpiryHours, setCodeExpiryHours] = useState("72");
    const [generatingCode, setGeneratingCode] = useState(false);
    const [page, setPage] = useState({ hasMore: false, nextCursor: null });
    const [loadingSessions, setLoadingSessions] = useState(true);
    const [loadingMessages, setLoadingMessages] = useState(false);
    const [sending, setSending] = useState(false);
    const [retryMessage, setRetryMessage] = useState(null);
    const [aiArtifacts, setAiArtifacts] = useState([]);
    const [aiView, setAiView] = useState("SUMMARY");
    const [aiQuestion, setAiQuestion] = useState("");
    const [aiBusy, setAiBusy] = useState(false);
    const [aiLoading, setAiLoading] = useState(false);
    const [aiError, setAiError] = useState("");
    const [members, setMembers] = useState([]);
    const [invitations, setInvitations] = useState([]);
    const [joinRequests, setJoinRequests] = useState([]);
    const [collaborationLoading, setCollaborationLoading] = useState(false);
    const [collaborationError, setCollaborationError] = useState("");
    const [sessionAccessError, setSessionAccessError] = useState("");
    const [inviteEmail, setInviteEmail] = useState("");
    const [inviteLink, setInviteLink] = useState("");
    const [sessionEditOpen, setSessionEditOpen] = useState(false);
    const [editName, setEditName] = useState("");
    const [editDescription, setEditDescription] = useState("");
    const [editJoinPolicy, setEditJoinPolicy] = useState("INVITE_ONLY");
    const scrollContainer = useRef(null);
    const previousScrollHeight = useRef(0);
    const selectedSessionIdRef = useRef(selectedSessionId);
    const latestCursorRef = useRef(null);
    const aiRequestKeysRef = useRef(new Map());
    const aiLoadRequestIdRef = useRef(0);

    useEffect(() => {
        selectedSessionIdRef.current = selectedSessionId;
    }, [selectedSessionId]);

    const selectedSession = useMemo(
        () => sessions.find(({ session }) => session._id === selectedSessionId)?.session ?? null,
        [selectedSessionId, sessions],
    );
    const selectedMembership = useMemo(
        () => sessions.find(({ session }) => session._id === selectedSessionId)?.membership ?? null,
        [selectedSessionId, sessions],
    );
    const canAdminister = ["OWNER", "ADMIN"].includes(selectedMembership?.role);
    const isOwner = selectedMembership?.role === "OWNER";

    const loadSessions = useCallback(async () => {
        setLoadingSessions(true);
        try {
            const { data } = await axios.get("/api/sessions");
            const nextSessions = data.sessions ?? [];
            setSessions(nextSessions);
            setSelectedSessionId((current) => (
                nextSessions.some(({ session }) => session._id === (current || initialSessionId))
                    ? current || initialSessionId
                    : nextSessions.some(({ session }) => session._id === current)
                    ? current
                    : nextSessions[0]?.session?._id ?? ""
            ));
        } catch (error) {
            toast.error(error.response?.data?.message || "Unable to load sessions");
        } finally {
            setLoadingSessions(false);
        }
    }, [axios, initialSessionId]);

    const loadCollaboration = useCallback(async (sessionId) => {
        if (!sessionId) return;
        setCollaborationLoading(true);
        setCollaborationError("");
        try {
            const memberRequest = axios.get(`/api/sessions/${sessionId}/members`);
            const adminRequests = canAdminister
                ? [
                    axios.get(`/api/sessions/${sessionId}/invitations`),
                    axios.get(`/api/sessions/${sessionId}/join-requests`),
                    axios.get(`/api/sessions/${sessionId}/invitation-codes`),
                ]
                : [];
            const [memberResponse, invitationResponse, requestResponse, codeResponse] = await Promise.all([
                memberRequest,
                ...adminRequests,
            ]);
            if (selectedSessionIdRef.current !== sessionId) return;
            setMembers(memberResponse.data.members ?? []);
            setInvitations(invitationResponse?.data.invitations ?? []);
            setJoinRequests(requestResponse?.data.requests ?? []);
            setInvitationCodes(codeResponse?.data.invitationCodes ?? codeResponse?.data.codes ?? []);
        } catch (error) {
            if (selectedSessionIdRef.current === sessionId) {
                setCollaborationError(error.response?.data?.message || "Unable to load session participants");
                if (error.response?.status === 403) {
                    setSessionAccessError("Your session access has changed. Refresh your session list to continue.");
                    setMessages([]);
                }
            }
        } finally {
            if (selectedSessionIdRef.current === sessionId) setCollaborationLoading(false);
        }
    }, [axios, canAdminister]);

    const loadMessages = useCallback(async (sessionId, cursor, prepend = false) => {
        if (!sessionId) return;
        setLoadingMessages(true);
        if (prepend && scrollContainer.current) {
            previousScrollHeight.current = scrollContainer.current.scrollHeight;
        }
        try {
            const { data } = await axios.get(`/api/sessions/${sessionId}/messages`, {
                params: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) },
            });
            if (selectedSessionIdRef.current === sessionId) {
                setMessages((current) => mergeMessages(current, data.messages ?? [], prepend));
                setPage(data.page ?? { hasMore: false, nextCursor: null });
                if (!prepend && !cursor) latestCursorRef.current = data.latestCursor ?? null;
            }
        } catch (error) {
            toast.error(error.response?.data?.message || "Unable to load session messages");
            if (error.response?.status === 403) {
                setSessionAccessError("Your session access has changed. Refresh your session list to continue.");
                setMessages([]);
            }
        } finally {
            setLoadingMessages(false);
        }
    }, [axios]);

    const loadAiArtifacts = useCallback(async (sessionId, type) => {
        if (!sessionId) return;
        const requestId = ++aiLoadRequestIdRef.current;
        setAiLoading(true);
        setAiError("");
        try {
            const { data } = await axios.get(`/api/sessions/${sessionId}/ai/artifacts`, {
                params: { limit: 50, ...(type ? { type } : {}) },
            });
            if (
                selectedSessionIdRef.current === sessionId
                && requestId === aiLoadRequestIdRef.current
            ) {
                setAiArtifacts(data.artifacts ?? []);
            }
        } catch (error) {
            if (
                selectedSessionIdRef.current === sessionId
                && requestId === aiLoadRequestIdRef.current
            ) {
                setAiError(error.response?.data?.message || "Unable to load session AI results");
            }
        } finally {
            if (requestId === aiLoadRequestIdRef.current) setAiLoading(false);
        }
    }, [axios]);

    useEffect(() => {
        void loadSessions();
    }, [loadSessions]);

    useEffect(() => {
        setMembers([]);
        setInvitations([]);
        setJoinRequests([]);
        setInvitationCodes([]);
        setInviteLink("");
        setGeneratedCode(null);
        if (selectedSessionId) void loadCollaboration(selectedSessionId);
    }, [loadCollaboration, selectedSessionId]);

    useEffect(() => {
        setSessionAccessError("");
    }, [selectedSessionId]);

    useEffect(() => {
        setAiArtifacts([]);
        setAiView("SUMMARY");
        setAiError("");
        if (selectedSessionId) void loadAiArtifacts(selectedSessionId);
    }, [loadAiArtifacts, selectedSessionId]);

    useEffect(() => {
        setMessages([]);
        setPage({ hasMore: false, nextCursor: null });
        setRetryMessage(null);
        setMessageInput("");
        latestCursorRef.current = null;
        if (selectedSessionId) void loadMessages(selectedSessionId);
    }, [loadMessages, selectedSessionId]);

    useEffect(() => {
        const container = scrollContainer.current;
        if (container && previousScrollHeight.current > 0) {
            container.scrollTop += container.scrollHeight - previousScrollHeight.current;
            previousScrollHeight.current = 0;
        } else if (container) {
            container.scrollTop = container.scrollHeight;
        }
    }, [messages]);

    useEffect(() => {
        if (!socket || !selectedSessionId) return undefined;

        const onMessageCreated = (message) => {
            if (message.sessionId !== selectedSessionId) return;
            setMessages((current) => mergeMessages(current, [message]));
        };
        const onSessionError = (error) => {
            setSessionAccessError(error.message || "Your access to this session has changed.");
            setMessages([]);
            toast.error(error.message || "Session access changed");
        };
        const onSessionEnded = (event) => {
            if (event.sessionId !== selectedSessionId) return;
            setSessions((current) => current.map((item) => (
                item.session._id === selectedSessionId
                    ? {
                        ...item,
                        session: {
                            ...item.session,
                            status: "ENDED",
                            endedAt: event.endedAt ?? item.session.endedAt,
                        },
                    }
                    : item
            )));
        };
        const onSessionMemberRemoved = (event) => {
            if (event.sessionId !== selectedSessionId) return;
            setMembers((current) => current.filter((member) => member.userId !== event.userId));
        };
        const onSessionAccessRevoked = (event) => {
            if (event.sessionId !== selectedSessionId) return;
            setSessions((current) => current.map((item) => (
                item.session._id === selectedSessionId
                    ? { ...item, membership: { ...item.membership, role: "MEMBER", status: "REMOVED" } }
                    : item
            )));
            setMembers((current) => current.filter((member) => member.userId !== authUser?._id));
            setSessionAccessError("Your access to this session has been revoked.");
            setMessages([]);
            socket.emit("session:unsubscribe", { sessionId: selectedSessionId });
        };
        const synchronizeSession = () => {
            socket.emit("session:subscribe", { sessionId: selectedSessionId }, (result) => {
                if (!result?.success) {
                    toast.error(result?.message || "Unable to join this session");
                }
            });

            const synchronizeMissedMessages = async () => {
                let after = latestCursorRef.current;
                if (!after) {
                    await loadMessages(selectedSessionId);
                    return;
                }
                let hasMore = true;
                while (hasMore && selectedSessionIdRef.current === selectedSessionId) {
                    const { data } = await axios.get(
                        `/api/sessions/${selectedSessionId}/messages`,
                        { params: { after, limit: 50 } },
                    );
                    if (selectedSessionIdRef.current !== selectedSessionId) break;
                    setMessages((current) => mergeMessages(current, data.messages ?? []));
                    latestCursorRef.current = data.latestCursor ?? latestCursorRef.current;
                    hasMore = Boolean(data.page?.hasMore && data.page?.nextCursor);
                    if (hasMore) after = data.page.nextCursor;
                }
            };

            void synchronizeMissedMessages().catch((error) => {
                if (selectedSessionIdRef.current === selectedSessionId) {
                    toast.error(error.response?.data?.message || "Unable to sync session messages");
                }
            });
        };
        socket.on("session:message-created", onMessageCreated);
        socket.on("session:error", onSessionError);
        socket.on("session:ended", onSessionEnded);
        socket.on("session:member-removed", onSessionMemberRemoved);
        socket.on("session:access-revoked", onSessionAccessRevoked);
        socket.on("connect", synchronizeSession);
        if (socket.connected) synchronizeSession();

        return () => {
            socket.off("session:message-created", onMessageCreated);
            socket.off("session:error", onSessionError);
            socket.off("session:ended", onSessionEnded);
            socket.off("session:member-removed", onSessionMemberRemoved);
            socket.off("session:access-revoked", onSessionAccessRevoked);
            socket.off("connect", synchronizeSession);
            if (socket.connected) {
                socket.emit("session:unsubscribe", { sessionId: selectedSessionId });
            }
        };
    }, [authUser?._id, axios, loadMessages, selectedSessionId, socket]);

    const createSession = async (event) => {
        event.preventDefault();
        const name = sessionName.trim();
        if (!name) return;

        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.post(
                "/api/sessions",
                { name, joinPolicy },
                { headers: { "X-CSRF-Token": csrfToken } },
            );
            const item = { session: data.session, membership: data.membership };
            setSessions((current) => [item, ...current]);
            setSelectedSessionId(data.session._id);
            setSessionName("");
            toast.success("Session created");
        } catch (error) {
            toast.error(error.response?.data?.message || "Unable to create session");
        }
    };

    const mutateSession = async (url, method, body = {}) => {
        const csrfToken = await getCsrfToken();
        const config = { headers: { "X-CSRF-Token": csrfToken } };
        if (method === "delete") return axios.delete(url, config);
        if (method === "patch") return axios.patch(url, body, config);
        return axios.post(url, body, config);
    };

    const runCollaborationAction = async (operation, successMessage, refresh = true) => {
        setCollaborationError("");
        try {
            await operation();
            if (refresh) await Promise.all([loadCollaboration(selectedSessionId), loadSessions()]);
            toast.success(successMessage);
            return true;
        } catch (error) {
            const message = error.response?.data?.message || "Unable to complete this session action";
            setCollaborationError(message);
            toast.error(message);
            return false;
        }
    };

    const inviteParticipant = async (event) => {
        event.preventDefault();
        const email = inviteEmail.trim();
        if (!email || !selectedSessionId) return;
        await runCollaborationAction(async () => {
            const { data } = await mutateSession(
                `/api/sessions/${selectedSessionId}/invitations`,
                "post",
                { email },
            );
            setInviteLink(`${window.location.origin}/invitations/${encodeURIComponent(data.token)}`);
            setInviteEmail("");
        }, "Invitation created. Copy and share the invitation link.");
    };

    const generateInvitationCode = async () => {
        if (!selectedSessionId || generatingCode) return;
        setGeneratingCode(true);
        setCollaborationError("");
        try {
            const { data } = await mutateSession(
                `/api/sessions/${selectedSessionId}/invitation-codes`,
                "post",
                { expiresInHours: Number(codeExpiryHours) },
            );
            setGeneratedCode({
                code: data.code ?? data.invitationCode?.code,
                expiresAt: data.invitationCode?.expiresAt ?? data.expiresAt,
                _id: data.invitationCode?._id ?? data._id,
            });
            await loadCollaboration(selectedSessionId);
            toast.success("Invitation code generated. Copy and share it now.");
        } catch (error) {
            const message = error.response?.data?.message || "Unable to generate invitation code";
            setCollaborationError(message);
            toast.error(message);
        } finally {
            setGeneratingCode(false);
        }
    };

    const revokeInvitationCode = async (codeId) => {
        if (!window.confirm("Revoke this invitation code? It can no longer be redeemed.")) return;
        await runCollaborationAction(
            () => mutateSession(
                `/api/sessions/${selectedSessionId}/invitation-codes/${codeId}`,
                "delete",
            ),
            "Invitation code revoked",
        );
    };

    const redeemInvitationCode = async (event) => {
        event.preventDefault();
        const code = invitationCodeInput.trim().toUpperCase();
        if (!code || redeemingCode) return;
        setRedeemingCode(true);
        setCollaborationError("");
        try {
            const { data } = await mutateSession("/api/invitation-codes/redeem", "post", { code });
            const sessionId = data.sessionId
                ?? data.membership?.sessionId
                ?? data.session?._id;
            if (!sessionId) throw new Error("The invitation response did not include a session.");
            setInvitationCodeInput("");
            await loadSessions();
            setSelectedSessionId(sessionId);
            toast.success("Invitation accepted. Opening your session.");
        } catch (error) {
            const message = error.response?.data?.message
                || error.message
                || "Unable to redeem invitation code";
            setCollaborationError(message);
            toast.error(message);
        } finally {
            setRedeemingCode(false);
        }
    };

    const copyInvitationCode = async () => {
        if (!generatedCode?.code) return;
        try {
            await navigator.clipboard.writeText(generatedCode.code);
            toast.success("Invitation code copied");
        } catch {
            setCollaborationError("Clipboard access failed. Select and copy the invitation code manually.");
        }
    };

    const revokeInvitation = (invitationId) => {
        if (!window.confirm("Revoke this pending invitation? Its link will stop working.")) return;
        void runCollaborationAction(
            () => mutateSession(`/api/sessions/${selectedSessionId}/invitations/${invitationId}`, "delete"),
            "Invitation revoked",
        );
    };

    const moderateJoinRequest = (userId, decision) => {
        void runCollaborationAction(
            () => mutateSession(
                `/api/sessions/${selectedSessionId}/join-requests/${userId}/${decision}`,
                "post",
            ),
            decision === "approve" ? "Join request approved" : "Join request rejected",
        );
    };

    const changeRole = (userId, role) => {
        void runCollaborationAction(
            () => mutateSession(`/api/sessions/${selectedSessionId}/members/${userId}/role`, "patch", { role }),
            "Participant role updated",
        );
    };

    const removeParticipant = (userId, fullname) => {
        if (!window.confirm(`Remove ${fullname || "this participant"} from the session?`)) return;
        void runCollaborationAction(
            () => mutateSession(`/api/sessions/${selectedSessionId}/members/${userId}`, "delete"),
            "Participant removed",
        );
    };

    const saveSessionDetails = async (event) => {
        event.preventDefault();
        await runCollaborationAction(async () => {
            await mutateSession(`/api/sessions/${selectedSessionId}`, "patch", {
                name: editName.trim(),
                description: editDescription,
                joinPolicy: editJoinPolicy,
            });
            setSessionEditOpen(false);
        }, "Session details updated");
    };

    const endCurrentSession = () => {
        if (!window.confirm("End this session? Participants will no longer be able to send messages.")) return;
        void runCollaborationAction(async () => {
            await mutateSession(`/api/sessions/${selectedSessionId}/end`, "post");
            setSessions((current) => current.map((item) => (
                item.session._id === selectedSessionId
                    ? { ...item, session: { ...item.session, status: "ENDED", endedAt: new Date().toISOString() } }
                    : item
            )));
        }, "Session ended");
    };

    const leaveCurrentSession = () => {
        if (!window.confirm("Leave this session? You will lose access to its chat and history.")) return;
        void runCollaborationAction(async () => {
            await mutateSession(`/api/sessions/${selectedSessionId}/leave`, "post");
            setSessions((current) => current.filter((item) => item.session._id !== selectedSessionId));
            setSelectedSessionId("");
        }, "You left the session", false);
    };

    const requestToJoin = async (event) => {
        event.preventDefault();
        const sessionId = joinSessionId.trim();
        if (!sessionId) return;
        const succeeded = await runCollaborationAction(
            () => mutateSession(`/api/sessions/${sessionId}/join-requests`, "post"),
            "Join request submitted",
            false,
        );
        if (succeeded) setJoinSessionId("");
    };

    const copyInvitationLink = async () => {
        try {
            await navigator.clipboard.writeText(inviteLink);
            toast.success("Invitation link copied");
        } catch {
            setCollaborationError("Clipboard access failed. Select and copy the invitation link manually.");
        }
    };

    const submitMessage = async (event) => {
        event.preventDefault();
        if (!selectedSessionId || sending) return;
        const targetSessionId = selectedSessionId;
        const body = retryMessage?.body ?? messageInput.trim();
        if (!body) return;
        const outgoing = retryMessage ?? {
            body,
            clientMessageId: globalThis.crypto.randomUUID(),
        };
        setSending(true);
        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.post(
                `/api/sessions/${targetSessionId}/messages`,
                outgoing,
                { headers: { "X-CSRF-Token": csrfToken } },
            );
            if (selectedSessionIdRef.current === targetSessionId) {
                setMessages((current) => mergeMessages(current, [data.message]));
                setMessageInput("");
                setRetryMessage(null);
            }
        } catch (error) {
            if (selectedSessionIdRef.current === targetSessionId) {
                setRetryMessage(outgoing);
                if (error.response?.status === 403) {
                    setSessionAccessError("Your session access has changed. Refresh your session list to continue.");
                    setMessages([]);
                }
                toast.error(error.response?.data?.message || "Message not confirmed; retry is available");
            }
        } finally {
            setSending(false);
        }
    };

    const requestAi = async (type, question = null) => {
        if (!selectedSessionId || aiBusy) return;
        const targetSessionId = selectedSessionId;
        const fingerprint = `${targetSessionId}:${type}:${question ?? ""}`;
        const idempotencyKey = aiRequestKeysRef.current.get(fingerprint)
            ?? globalThis.crypto.randomUUID();
        aiRequestKeysRef.current.set(fingerprint, idempotencyKey);
        setAiView(type);
        setAiBusy(true);
        setAiError("");
        try {
            const csrfToken = await getCsrfToken();
            const endpoint = type === "ANSWER"
                ? `/api/sessions/${targetSessionId}/ai/ask`
                : `/api/sessions/${targetSessionId}/ai/generate`;
            const body = type === "ANSWER"
                ? { question, idempotencyKey }
                : { type, idempotencyKey };
            const { data } = await axios.post(endpoint, body, {
                headers: { "X-CSRF-Token": csrfToken },
            });
            aiRequestKeysRef.current.delete(fingerprint);
            if (selectedSessionIdRef.current === targetSessionId) {
                setAiArtifacts((current) => [
                    data.artifact,
                    ...current.filter((artifact) => artifact.id !== data.artifact.id),
                ]);
            }
            if (type === "ANSWER") setAiQuestion("");
        } catch (error) {
            if (selectedSessionIdRef.current === targetSessionId) {
                setAiError(error.response?.data?.message || "Unable to complete the AI request");
                if (error.response?.status === 403) {
                    setSessionAccessError("Your session access has changed. Refresh your session list to continue.");
                    setMessages([]);
                }
            }
        } finally {
            setAiBusy(false);
        }
    };

    const viewAiType = (type) => {
        setAiView(type);
        void loadAiArtifacts(selectedSessionId, type);
    };

    const activeAiArtifact = aiArtifacts.find((artifact) => artifact.type === aiView);
    const generateForView = () => {
        if (aiView === "ACTION_ITEMS" || aiView === "DECISIONS") {
            void requestAi(aiView);
        }
    };

    return (
        <div className="grid h-full min-h-0 grid-cols-1 overflow-hidden rounded-xl border border-gray-600 bg-gray-950/40 text-white md:grid-cols-[260px_1fr]">
            <aside className="flex min-h-0 flex-col border-b border-gray-700 p-4 md:border-b-0 md:border-r">
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-lg font-semibold">Sessions</h2>
                    <button
                        type="button"
                        onClick={() => void loadSessions()}
                        className="rounded px-2 py-1 text-xs text-violet-200 hover:bg-white/10"
                    >
                        Refresh
                    </button>
                </div>
                <form onSubmit={createSession} className="mb-4 flex gap-2">
                    <input
                        value={sessionName}
                        onChange={(event) => setSessionName(event.target.value)}
                        maxLength={120}
                        placeholder="New session"
                        aria-label="New session name"
                        className="min-w-0 flex-1 rounded bg-gray-800 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-violet-400"
                    />
                    <button
                        type="submit"
                        disabled={!sessionName.trim()}
                        className="rounded bg-violet-600 px-3 text-sm disabled:opacity-50"
                    >
                        Create
                    </button>
                </form>
                <form onSubmit={redeemInvitationCode} className="mb-4 space-y-2 border-b border-gray-700 pb-4">
                    <label htmlFor="invitation-code" className="block text-xs text-gray-400">
                        Enter invitation code
                    </label>
                    <input
                        id="invitation-code"
                        value={invitationCodeInput}
                        onChange={(event) => setInvitationCodeInput(event.target.value.toUpperCase())}
                        autoCapitalize="characters"
                        autoComplete="off"
                        maxLength={32}
                        placeholder="ABCD-EFGH-JKLM-NPQR"
                        className="w-full rounded bg-gray-800 px-3 py-2 text-xs uppercase"
                    />
                    <button
                        type="submit"
                        disabled={!invitationCodeInput.trim() || redeemingCode}
                        className="w-full rounded bg-gray-800 px-3 py-2 text-xs text-violet-200 disabled:opacity-50"
                    >
                        {redeemingCode ? "Redeeming…" : "Redeem code"}
                    </button>
                </form>
                <label className="mb-4 block text-xs text-gray-400">
                    New session access
                    <select
                        value={joinPolicy}
                        onChange={(event) => setJoinPolicy(event.target.value)}
                        className="mt-1 block w-full rounded bg-gray-800 px-2 py-2 text-sm text-gray-200"
                    >
                        <option value="INVITE_ONLY">Invitation only</option>
                        <option value="REQUEST_TO_JOIN">Allow join requests</option>
                    </select>
                </label>
                <form onSubmit={requestToJoin} className="mb-4 space-y-2 border-b border-gray-700 pb-4">
                    <label htmlFor="join-session-id" className="block text-xs text-gray-400">
                        Have a session ID? Request access
                    </label>
                    <input
                        id="join-session-id"
                        value={joinSessionId}
                        onChange={(event) => setJoinSessionId(event.target.value)}
                        placeholder="Session ID"
                        className="w-full rounded bg-gray-800 px-3 py-2 text-xs"
                    />
                    <button
                        type="submit"
                        disabled={!joinSessionId.trim()}
                        className="w-full rounded bg-gray-800 px-3 py-2 text-xs text-violet-200 disabled:opacity-50"
                    >
                        Request to join
                    </button>
                </form>
                <div className="min-h-0 space-y-1 overflow-y-auto">
                    {loadingSessions && <p className="text-sm text-gray-400">Loading sessions…</p>}
                    {!loadingSessions && sessions.length === 0 && (
                        <p className="text-sm text-gray-400">You are not a member of any sessions yet.</p>
                    )}
                    {sessions.map(({ session, membership }) => (
                        <button
                            key={session._id}
                            type="button"
                            onClick={() => setSelectedSessionId(session._id)}
                            className={`w-full rounded-lg p-3 text-left hover:bg-white/10 ${selectedSessionId === session._id ? "bg-violet-500/20" : ""}`}
                        >
                            <span className="block truncate font-medium">{session.name}</span>
                            <span className="text-xs text-gray-400">
                                {membership.role.toLowerCase()} · {session.status.toLowerCase()}
                            </span>
                        </button>
                    ))}
                </div>
            </aside>

            <section className="flex min-h-0 flex-col">
                {selectedSession ? (
                    <>
                        <header className="border-b border-gray-700 px-5 py-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <h2 className="font-semibold">{selectedSession.name}</h2>
                                    {selectedSession.description && (
                                        <p className="mt-1 text-sm text-gray-400">{selectedSession.description}</p>
                                    )}
                                    <p className="mt-1 text-xs text-gray-400">
                                        {selectedSession.status.toLowerCase()} · Owner: {
                                            members.find((member) => member.role === "OWNER")?.fullname
                                            || (selectedSession.ownerId === authUser?._id ? authUser?.fullname : "Session owner")
                                        } · {members.length} participant{members.length === 1 ? "" : "s"}
                                    </p>
                                    {selectedSession.status === "ENDED" && (
                                        <p className="mt-1 text-xs text-amber-300">
                                            This session has ended. History remains available; sending is disabled.
                                        </p>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {isOwner && selectedSession.status === "ACTIVE" && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEditName(selectedSession.name);
                                                setEditDescription(selectedSession.description || "");
                                                setEditJoinPolicy(selectedSession.joinPolicy || "INVITE_ONLY");
                                                setSessionEditOpen((open) => !open);
                                            }}
                                            className="rounded bg-gray-800 px-3 py-2 text-xs text-violet-200"
                                        >
                                            Edit session
                                        </button>
                                    )}
                                    {isOwner && selectedSession.status === "ACTIVE" && (
                                        <button
                                            type="button"
                                            onClick={endCurrentSession}
                                            className="rounded bg-red-950 px-3 py-2 text-xs text-red-200"
                                        >
                                            End session
                                        </button>
                                    )}
                                    {!isOwner && selectedMembership?.status === "ACTIVE" && selectedSession.status === "ACTIVE" && (
                                        <button
                                            type="button"
                                            onClick={leaveCurrentSession}
                                            className="rounded bg-gray-800 px-3 py-2 text-xs text-gray-200"
                                        >
                                            Leave session
                                        </button>
                                    )}
                                </div>
                            </div>
                            {sessionEditOpen && (
                                <form onSubmit={saveSessionDetails} className="mt-4 grid gap-2 sm:grid-cols-2">
                                    <input
                                        value={editName}
                                        onChange={(event) => setEditName(event.target.value)}
                                        maxLength={120}
                                        required
                                        aria-label="Session title"
                                        className="rounded bg-gray-800 px-3 py-2 text-sm"
                                    />
                                    <input
                                        value={editDescription}
                                        onChange={(event) => setEditDescription(event.target.value)}
                                        maxLength={2000}
                                        aria-label="Session description"
                                        placeholder="Description"
                                        className="rounded bg-gray-800 px-3 py-2 text-sm"
                                    />
                                    <label className="text-xs text-gray-400">
                                        Join policy
                                        <select
                                            value={editJoinPolicy}
                                            onChange={(event) => setEditJoinPolicy(event.target.value)}
                                            className="mt-1 block w-full rounded bg-gray-800 px-3 py-2 text-sm text-gray-200"
                                        >
                                            <option value="INVITE_ONLY">Invitation only</option>
                                            <option value="REQUEST_TO_JOIN">Allow join requests</option>
                                        </select>
                                    </label>
                                    <div className="flex gap-2 sm:col-span-2">
                                        <button type="submit" className="rounded bg-violet-700 px-3 py-2 text-xs">Save</button>
                                        <button type="button" onClick={() => setSessionEditOpen(false)} className="rounded bg-gray-800 px-3 py-2 text-xs">Cancel</button>
                                    </div>
                                </form>
                            )}
                            {canAdminister && selectedSession.status === "ACTIVE" && (
                                <section aria-label="Invitation codes" className="mt-5 border-t border-gray-700 pt-4">
                                    <h4 className="text-sm font-medium">Invitation codes</h4>
                                    <div className="mt-2 flex items-center gap-2">
                                        <label htmlFor="invitation-code-expiry" className="text-xs text-gray-400">Expires in</label>
                                        <select
                                            id="invitation-code-expiry"
                                            value={codeExpiryHours}
                                            onChange={(event) => setCodeExpiryHours(event.target.value)}
                                            className="rounded bg-gray-800 px-2 py-1 text-xs"
                                        >
                                            <option value="24">24 hours</option>
                                            <option value="72">72 hours</option>
                                            <option value="168">7 days</option>
                                        </select>
                                        <button
                                            type="button"
                                            disabled={generatingCode}
                                            onClick={() => void generateInvitationCode()}
                                            className="ml-auto rounded bg-violet-700 px-3 py-1.5 text-xs disabled:opacity-50"
                                        >
                                            {generatingCode ? "Generating…" : "Generate code"}
                                        </button>
                                    </div>
                                    {generatedCode && (
                                        <div className="mt-3 rounded-lg border border-violet-800 bg-violet-950/30 p-3">
                                            <p className="text-xs text-violet-200">Copy this code now; it will not be shown again.</p>
                                            <div className="mt-2 flex gap-2">
                                                <input
                                                    readOnly
                                                    aria-label="Generated invitation code"
                                                    value={generatedCode.code ?? ""}
                                                    onFocus={(event) => event.target.select()}
                                                    className="min-w-0 flex-1 rounded bg-gray-950 px-2 py-2 text-center font-mono text-sm tracking-wider"
                                                />
                                                <button type="button" onClick={() => void copyInvitationCode()} className="rounded bg-violet-700 px-3 text-xs">
                                                    Copy
                                                </button>
                                            </div>
                                            {generatedCode.expiresAt && (
                                                <p className="mt-2 text-xs text-gray-400">
                                                    Expires {new Date(generatedCode.expiresAt).toLocaleString()} · single use
                                                </p>
                                            )}
                                        </div>
                                    )}
                                    {invitationCodes.length === 0 ? (
                                        <p className="mt-2 text-xs text-gray-400">No codes generated.</p>
                                    ) : (
                                        <ul className="mt-2 space-y-2">
                                            {invitationCodes.map((item) => (
                                                <li key={item._id} className="flex items-center justify-between gap-2 rounded-lg bg-gray-900/70 p-2 text-xs">
                                                    <span>
                                                        {String(item.status || "ACTIVE").toLowerCase()} · expires {new Date(item.expiresAt).toLocaleString()}
                                                    </span>
                                                    {item.status === "ACTIVE" && (
                                                        <button
                                                            type="button"
                                                            onClick={() => void revokeInvitationCode(item._id)}
                                                            className="rounded bg-gray-800 px-2 py-1 text-red-300"
                                                        >
                                                            Revoke
                                                        </button>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </section>
                            )}
                        </header>
                        {sessionAccessError ? (
                            <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                                <p className="text-red-300">{sessionAccessError}</p>
                                <button
                                    type="button"
                                    onClick={() => void loadSessions()}
                                    className="rounded bg-gray-800 px-3 py-2 text-sm text-violet-200"
                                >
                                    Refresh session list
                                </button>
                            </div>
                        ) : (
                        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(260px,1fr)_minmax(220px,auto)] overflow-y-auto xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-1 xl:overflow-hidden">
                            <div className="flex min-h-0 flex-col border-b border-gray-700 xl:border-b-0">
                                <div ref={scrollContainer} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                                    {page.hasMore && (
                                        <div className="text-center">
                                            <button
                                                type="button"
                                                disabled={loadingMessages}
                                                onClick={() => void loadMessages(
                                                    selectedSessionId,
                                                    page.nextCursor,
                                                    true,
                                                )}
                                                className="rounded px-3 py-1 text-sm text-violet-200 hover:bg-white/10"
                                            >
                                                {loadingMessages ? "Loading…" : "Load older messages"}
                                            </button>
                                        </div>
                                    )}
                                    {!loadingMessages && messages.length === 0 && (
                                        <p className="py-8 text-center text-sm text-gray-400">
                                            No messages yet. Start the conversation.
                                        </p>
                                    )}
                                    {messages.map((message) => {
                                        const ownMessage = message.senderId === authUser?._id;
                                        return (
                                            <div
                                                key={message._id}
                                                className={`flex ${ownMessage ? "justify-end" : "justify-start"}`}
                                            >
                                                <article className={`max-w-[80%] rounded-xl px-3 py-2 ${ownMessage ? "bg-violet-600/70" : "bg-gray-800"}`}>
                                                    {!ownMessage && (
                                                        <p className="mb-1 text-xs text-violet-200">
                                                            {message.senderName || "Session member"}
                                                        </p>
                                                    )}
                                                    <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
                                                    <time className="mt-1 block text-right text-[10px] text-gray-300">
                                                        {messageTime(message.createdAt)}
                                                    </time>
                                                </article>
                                            </div>
                                        );
                                    })}
                                </div>
                                <form onSubmit={submitMessage} className="flex gap-2 border-t border-gray-700 p-3">
                                    <input
                                        value={retryMessage?.body ?? messageInput}
                                        onChange={(event) => {
                                            setRetryMessage(null);
                                            setMessageInput(event.target.value);
                                        }}
                                        maxLength={4000}
                                        disabled={selectedSession.status !== "ACTIVE" || sending}
                                        placeholder={retryMessage ? "Retry the unconfirmed message" : "Write a message"}
                                        aria-label="Session message"
                                        className="min-w-0 flex-1 rounded-lg bg-gray-800 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-violet-400 disabled:opacity-50"
                                    />
                                    <button
                                        type="submit"
                                        disabled={selectedSession.status !== "ACTIVE" || sending || !(retryMessage?.body ?? messageInput).trim()}
                                        className="rounded-lg bg-violet-600 px-4 text-sm font-medium disabled:opacity-50"
                                    >
                                        {sending ? "Sending…" : retryMessage ? "Retry" : "Send"}
                                    </button>
                                </form>
                            </div>
                            <aside className="min-h-0 overflow-y-auto border-gray-700 p-4 xl:border-l">
                                <section aria-label="Session participants" className="mb-6 border-b border-gray-700 pb-5">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="font-semibold">Participants</h3>
                                        <button
                                            type="button"
                                            onClick={() => void loadCollaboration(selectedSessionId)}
                                            className="rounded px-2 py-1 text-xs text-violet-200 hover:bg-white/10"
                                        >
                                            Refresh
                                        </button>
                                    </div>
                                    {collaborationLoading && <p role="status" className="mt-3 text-sm text-gray-400">Loading participants…</p>}
                                    {collaborationError && <p role="alert" className="mt-3 text-sm text-red-300">{collaborationError}</p>}
                                    {!collaborationLoading && !collaborationError && members.length === 0 && (
                                        <p className="mt-3 text-sm text-gray-400">No active participants found.</p>
                                    )}
                                    <ul className="mt-3 space-y-2">
                                        {members.map((member) => {
                                            const canRemove = member.role !== "OWNER"
                                                && (isOwner || (selectedMembership?.role === "ADMIN" && member.role === "MEMBER"));
                                            return (
                                                <li key={member._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-900/70 p-2">
                                                    <div className="min-w-0">
                                                        <p className="truncate text-sm">{member.fullname}</p>
                                                        <p className="text-xs text-gray-400">{member.role.toLowerCase()} · active</p>
                                                    </div>
                                                    <div className="flex items-center gap-1">
                                                        {isOwner && member.role !== "OWNER" && selectedSession.status === "ACTIVE" && (
                                                            <select
                                                                value={member.role}
                                                                aria-label={`Role for ${member.fullname}`}
                                                                onChange={(event) => changeRole(member.userId, event.target.value)}
                                                                className="rounded bg-gray-800 px-2 py-1 text-xs"
                                                            >
                                                                <option value="MEMBER">Member</option>
                                                                <option value="ADMIN">Admin</option>
                                                            </select>
                                                        )}
                                                        {canRemove && selectedSession.status === "ACTIVE" && (
                                                            <button
                                                                type="button"
                                                                onClick={() => removeParticipant(member.userId, member.fullname)}
                                                                className="rounded px-2 py-1 text-xs text-red-300 hover:bg-red-950"
                                                            >
                                                                Remove
                                                            </button>
                                                        )}
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>

                                    {canAdminister && selectedSession.status === "ACTIVE" && (
                                        <form onSubmit={inviteParticipant} className="mt-4 space-y-2">
                                            <label htmlFor="invite-email" className="block text-xs text-gray-400">Invite by email</label>
                                            <div className="flex gap-2">
                                                <input
                                                    id="invite-email"
                                                    type="email"
                                                    required
                                                    value={inviteEmail}
                                                    onChange={(event) => setInviteEmail(event.target.value)}
                                                    placeholder="person@example.com"
                                                    className="min-w-0 flex-1 rounded bg-gray-800 px-3 py-2 text-sm"
                                                />
                                                <button type="submit" className="rounded bg-violet-700 px-3 text-xs">Invite</button>
                                            </div>
                                            <p className="text-xs text-gray-500">No email delivery is configured; share the generated secure link directly.</p>
                                        </form>
                                    )}
                                    {inviteLink && (
                                        <div className="mt-3 rounded-lg border border-violet-800 bg-violet-950/30 p-3">
                                            <p className="text-xs text-violet-200">Invitation link (shown only after creation)</p>
                                            <input
                                                readOnly
                                                aria-label="Invitation link"
                                                value={inviteLink}
                                                onFocus={(event) => event.target.select()}
                                                className="mt-2 w-full rounded bg-gray-950 px-2 py-2 text-xs"
                                            />
                                            <button type="button" onClick={() => void copyInvitationLink()} className="mt-2 rounded bg-violet-700 px-3 py-2 text-xs">
                                                Copy link
                                            </button>
                                        </div>
                                    )}

                                    {canAdminister && (
                                        <div className="mt-5">
                                            <h4 className="text-sm font-medium">Invitations</h4>
                                            {invitations.length === 0 ? (
                                                <p className="mt-2 text-xs text-gray-400">No invitations yet.</p>
                                            ) : (
                                                <ul className="mt-2 space-y-2">
                                                    {invitations.map((invitation) => (
                                                        <li key={invitation._id} className="rounded-lg bg-gray-900/70 p-2 text-xs">
                                                            <p className="break-all">{invitation.inviteeEmail || invitation.inviteeUserId || "Invitee"}</p>
                                                            <p className="mt-1 text-gray-400">
                                                                {invitation.status.toLowerCase()} · expires {new Date(invitation.expiresAt).toLocaleString()}
                                                            </p>
                                                            {invitation.status === "PENDING" && selectedSession.status === "ACTIVE" && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => revokeInvitation(invitation._id)}
                                                                    className="mt-2 rounded bg-gray-800 px-2 py-1 text-red-300"
                                                                >
                                                                    Revoke
                                                                </button>
                                                            )}
                                                        </li>
                                                    ))}
                                                </ul>
                                            )}
                                        </div>
                                    )}

                                    {canAdminister && (
                                        <div className="mt-5">
                                            <h4 className="text-sm font-medium">Join requests</h4>
                                            {joinRequests.length === 0 ? (
                                                <p className="mt-2 text-xs text-gray-400">No pending requests.</p>
                                            ) : (
                                                <ul className="mt-2 space-y-2">
                                                    {joinRequests.map((request) => (
                                                        <li key={request._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-900/70 p-2">
                                                            <div className="min-w-0">
                                                                <p className="truncate text-xs">{request.fullname || "Pending participant"}</p>
                                                            </div>
                                                            <div className="flex gap-1">
                                                                <button type="button" onClick={() => moderateJoinRequest(request.userId, "approve")} className="rounded bg-green-900 px-2 py-1 text-[10px]">Admit</button>
                                                                <button type="button" onClick={() => moderateJoinRequest(request.userId, "reject")} className="rounded bg-red-950 px-2 py-1 text-[10px]">Reject</button>
                                                            </div>
                                                        </li>
                                                    ))}
                                                </ul>
                                            )}
                                        </div>
                                    )}
                                </section>
                                <section aria-label="Session AI tools">
                                <h3 className="font-semibold">AI assistant</h3>
                                <p className="mt-1 text-xs text-gray-400">
                                    A bounded excerpt of stored messages is sent to the configured AI provider only when requested.
                                </p>
                                <div className="mt-4 grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        disabled={aiBusy || selectedSession.status !== "ACTIVE"}
                                        onClick={() => void requestAi("SUMMARY")}
                                        className="rounded bg-violet-700 px-2 py-2 text-xs font-medium disabled:opacity-50"
                                    >
                                        Generate Summary
                                    </button>
                                    <button
                                        type="button"
                                        disabled={aiBusy || selectedSession.status !== "ACTIVE"}
                                        onClick={() => void requestAi("MEETING_NOTES")}
                                        className="rounded bg-violet-700 px-2 py-2 text-xs font-medium disabled:opacity-50"
                                    >
                                        Generate Notes
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => viewAiType("ACTION_ITEMS")}
                                        className={`rounded px-2 py-2 text-xs font-medium ${aiView === "ACTION_ITEMS" ? "bg-violet-500/30" : "bg-gray-800"}`}
                                    >
                                        View Action Items
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => viewAiType("DECISIONS")}
                                        className={`rounded px-2 py-2 text-xs font-medium ${aiView === "DECISIONS" ? "bg-violet-500/30" : "bg-gray-800"}`}
                                    >
                                        View Decisions
                                    </button>
                                </div>
                                <form
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        void requestAi("ANSWER", aiQuestion.trim());
                                    }}
                                    className="mt-4 space-y-2"
                                >
                                    <label htmlFor="session-ai-question" className="block text-sm font-medium">
                                        Ask about this conversation
                                    </label>
                                    <textarea
                                        id="session-ai-question"
                                        value={aiQuestion}
                                        onChange={(event) => setAiQuestion(event.target.value)}
                                        maxLength={2000}
                                        rows={3}
                                        placeholder="Ask a question grounded in session messages"
                                        className="w-full resize-y rounded-lg bg-gray-800 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-violet-400"
                                    />
                                    <button
                                        type="submit"
                                        disabled={aiBusy || selectedSession.status !== "ACTIVE" || !aiQuestion.trim()}
                                        className="rounded bg-violet-700 px-3 py-2 text-sm font-medium disabled:opacity-50"
                                    >
                                        {aiBusy && aiView === "ANSWER" ? "Asking…" : "Ask AI"}
                                    </button>
                                </form>
                                <div aria-live="polite" className="mt-4 border-t border-gray-700 pt-4 text-sm">
                                    {aiBusy && <p className="text-violet-200">AI is processing the request…</p>}
                                    {aiLoading && <p className="text-gray-400">Loading saved AI results…</p>}
                                    {aiError && <p role="alert" className="text-red-300">{aiError}</p>}
                                    {activeAiArtifact ? (
                                        <div className="mt-2 space-y-3">
                                            {activeAiArtifact.contextTruncated && (
                                                <p className="rounded bg-amber-950/50 p-2 text-xs text-amber-200">
                                                    This result uses a bounded subset of the conversation
                                                    ({activeAiArtifact.contextWindow.includedMessageCount} of {activeAiArtifact.sourceMessageCount} messages).
                                                </p>
                                            )}
                                            <div className="break-words text-gray-200">
                                                {renderAiArtifact(activeAiArtifact)}
                                            </div>
                                        </div>
                                    ) : !aiBusy && !aiLoading && !aiError ? (
                                        <div>
                                            <p className="text-gray-400">
                                                {aiView === "SUMMARY" && "No saved summary yet."}
                                                {aiView === "MEETING_NOTES" && "No saved meeting notes yet."}
                                                {aiView === "ACTION_ITEMS" && "No saved action items yet."}
                                                {aiView === "DECISIONS" && "No saved decisions yet."}
                                                {aiView === "ANSWER" && "Ask a question to get a conversation-grounded answer."}
                                            </p>
                                            {["ACTION_ITEMS", "DECISIONS"].includes(aiView) && (
                                                <button
                                                    type="button"
                                                    disabled={selectedSession.status !== "ACTIVE"}
                                                    onClick={generateForView}
                                                    className="mt-3 rounded bg-gray-800 px-3 py-2 text-xs text-violet-200 disabled:opacity-50"
                                                >
                                                    Generate {aiView === "ACTION_ITEMS" ? "action items" : "decisions"}
                                                </button>
                                            )}
                                        </div>
                                    ) : null}
                                </div>
                                </section>
                            </aside>
                        </div>
                        )}
                    </>
                ) : (
                    <div className="flex flex-1 items-center justify-center p-6 text-center text-gray-400">
                        {loadingSessions
                            ? "Loading your sessions…"
                            : "Create a session or select one you have joined."}
                    </div>
                )}
            </section>
        </div>
    );
};

export default SessionChat;
