import { useContext, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { AuthContext } from "../context/Authcontext.jsx";

const InvitationAcceptPage = () => {
    const { token } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const { authUser, authLoading, axios, getCsrfToken } = useContext(AuthContext);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");
    const [accepted, setAccepted] = useState(false);

    const acceptInvitation = async () => {
        if (!authUser || submitting) return;
        setSubmitting(true);
        setError("");
        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.post(
                `/api/invitations/${encodeURIComponent(token)}/accept`,
                {},
                { headers: { "X-CSRF-Token": csrfToken } },
            );
            setAccepted(true);
            navigate("/", {
                replace: true,
                state: { sessionId: data.membership.sessionId },
            });
        } catch (requestError) {
            const status = requestError.response?.status;
            if (status === 410) {
                setError("This invitation has expired. Ask the session owner for a new link.");
            } else if (status === 403) {
                setError("This invitation was issued to a different account. Sign in with the invited account.");
            } else if (status === 404) {
                setError("This invitation is invalid, revoked, or has already been used.");
            } else {
                setError(requestError.response?.data?.message || "Unable to accept this invitation.");
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <main className="flex min-h-screen items-center justify-center bg-gray-950 px-4 text-white">
            <section className="w-full max-w-lg rounded-2xl border border-gray-700 bg-gray-900 p-6 shadow-xl">
                <h1 className="text-xl font-semibold">Join a collaboration session</h1>
                <p className="mt-2 text-sm text-gray-300">
                    Invitation links are single-use, expire after 72 hours, and are restricted to the invited account or email.
                </p>
                {error && <p role="alert" className="mt-4 rounded bg-red-950/60 p-3 text-sm text-red-200">{error}</p>}
                {accepted ? (
                    <p role="status" className="mt-4 text-green-300">Invitation accepted. Opening your session…</p>
                ) : authLoading ? (
                    <p role="status" className="mt-4 text-gray-300">Checking your sign-in…</p>
                ) : authUser ? (
                    <div className="mt-5">
                        <p className="text-sm text-gray-300">Signed in as {authUser.email}</p>
                        <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void acceptInvitation()}
                            className="mt-4 rounded-lg bg-violet-600 px-4 py-2 font-medium disabled:opacity-50"
                        >
                            {submitting ? "Accepting…" : "Accept invitation"}
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => navigate("/login", {
                            state: { from: `${location.pathname}${location.search}` },
                        })}
                        className="mt-5 rounded-lg bg-violet-600 px-4 py-2 font-medium"
                    >
                        Sign in to accept
                    </button>
                )}
            </section>
        </main>
    );
};

export default InvitationAcceptPage;
