import { createContext, useEffect, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { io } from "socket.io-client";

const backendUrl = import.meta.env.VITE_BACKEND_URL;
axios.defaults.baseURL = backendUrl;
axios.defaults.withCredentials = true;

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
    const [authUser, setAuthUser] = useState(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [onlineUsers, setOnlineUsers] = useState([]);
    const [socket, setSocket] = useState(null);

    const getCsrfToken = async () => {
        const { data } = await axios.get("/api/auth/csrf");
        return data.csrfToken;
    };

    const connectSocket = (userData) => {
        if (!userData) return;

        socket?.disconnect();

        const newSocket = io(backendUrl, {
            withCredentials: true,
            transports: ["websocket"],
        });

        newSocket.on("connect", () => {
            setSocket(newSocket);
        });

        newSocket.on("getOnlineUsers", (userIds) => {
            setOnlineUsers(userIds);
        });

        newSocket.connect();
    };

    const checkAuth = async () => {
        try {
            const { data } = await axios.get("/api/auth/check");
            if (data.success) {
                setAuthUser(data.user);
                connectSocket(data.user);
                localStorage.removeItem("token");
            }
        } catch {
            const legacyToken = localStorage.getItem("token");
            if (!legacyToken) {
                setAuthUser(null);
                return;
            }

            try {
                const csrfToken = await getCsrfToken();
                const { data } = await axios.post("/api/auth/migrate", null, {
                    headers: {
                        Authorization: `Bearer ${legacyToken}`,
                        "X-CSRF-Token": csrfToken,
                    },
                });
                localStorage.removeItem("token");
                setAuthUser(data.user);
                connectSocket(data.user);
            } catch (error) {
                if (error.response?.status === 401) {
                    localStorage.removeItem("token");
                }
                setAuthUser(null);
            }
        } finally {
            setAuthLoading(false);
        }
    };

    const login = async (state, credentials) => {
        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.post(`/api/auth/${state}`, credentials, {
                headers: { "X-CSRF-Token": csrfToken },
            });
            if (data.success) {
                setAuthUser(data.user);
                connectSocket(data.user);
                toast.success(data.message);
            } else {
                toast.error(data.message);
            }
        } catch (error) {
            toast.error(error.response?.data?.message || "Error logging in");
        }
    };

    const logout = async () => {
        try {
            const csrfToken = await getCsrfToken();
            await axios.post("/api/auth/logout", null, {
                headers: { "X-CSRF-Token": csrfToken },
            });
            toast.success("Logged out successfully");
        } catch {
            toast.error("Error logging out");
        } finally {
            setAuthUser(null);
            setOnlineUsers([]);
            socket?.disconnect();
            setSocket(null);
        }
    };

    const updateProfile = async (body) => {
        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.put("/api/auth/update-profile", body, {
                headers: { "X-CSRF-Token": csrfToken },
            });
            if (data.success) {
                setAuthUser(data.user);
                toast.success("Profile updated successfully");
            } else {
                toast.error(data.message);
            }
        } catch (error) {
            toast.error(error.response?.data?.message || "Error updating profile");
        }
    };

    useEffect(() => {
        checkAuth();
    }, []);

    const value = {
        axios,
        authUser,
        authLoading,
        setAuthUser,
        onlineUsers,
        setOnlineUsers,
        socket,
        setSocket,
        login,
        logout,
        updateProfile,
        checkAuth,
        getCsrfToken,
    };

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};
