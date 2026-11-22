import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AuthContext } from "./Authcontext.jsx";
import toast from "react-hot-toast";

export const ChatContext = createContext();

export const ChatProvider = ({ children }) => {
    const [messages, setMessages] = useState([]);
    const [users, setUsers] = useState([]);
    const [selectedUser, setSelectedUser] = useState(null);
    const [unseenMessages, setUnseenMessages] = useState({});
    const pendingMessageIds = useRef(new Map());

    const { socket, axios, getCsrfToken } = useContext(AuthContext);

    const getUsers = async () => {
        try {
            const { data } = await axios.get("/api/messages/users");
            if (data.success) {
                setUsers(data.users || []);
                setUnseenMessages(data.unseenMessages || {});
            }
        } catch (error) {
            toast.error("Error fetching users");
            console.error("Error fetching users:", error);
        }
    };

    const getMessages = async (userId) => {
        try {
            const { data } = await axios.get(`/api/messages/${userId}`);
            if (data.success) {
                setMessages(data.messages || []);
            }
        } catch (error) {
            toast.error("Error fetching messages");
            console.error("Error fetching messages:", error);
        }
    };

    const sendMessage = async (messageData) => {
        if (!selectedUser) return false;
        const receiverId = selectedUser._id;
        const pendingKey = JSON.stringify([
            receiverId,
            messageData.text ?? "",
            messageData.image ?? "",
        ]);
        const clientMessageId = pendingMessageIds.current.get(pendingKey)
            ?? globalThis.crypto.randomUUID();
        pendingMessageIds.current.set(pendingKey, clientMessageId);
        try {
            const csrfToken = await getCsrfToken();
            const { data } = await axios.post(
                `/api/messages/send/${receiverId}`,
                { ...messageData, clientMessageId },
                { headers: { "X-CSRF-Token": csrfToken } },
            );
            if (data.success) {
                pendingMessageIds.current.delete(pendingKey);
                setMessages((previousMessages) => previousMessages.some(
                    (message) => message._id === data.newMessage._id,
                ) ? previousMessages : [...previousMessages, data.newMessage]);
                return true;
            }
            return false;
        } catch (error) {
            toast.error("Error sending message");
            console.error("Error sending message:", error);
            return false;
        }
    };

    const subscribeToMessages = () => {
        if (!socket) return;
        socket.on("newMessage", (newMessage) => {
            if (selectedUser && newMessage.senderId === selectedUser._id) {
                newMessage.seen = true;
                setMessages((previousMessages) => [...previousMessages, newMessage]);
                getCsrfToken()
                    .then((csrfToken) => axios.put(
                        `/api/messages/mark/${newMessage._id}`,
                        null,
                        { headers: { "X-CSRF-Token": csrfToken } },
                    ))
                    .catch((error) => {
                        console.error("Error marking message as seen:", error);
                    });
            } else {
                setUnseenMessages((previousUnseenMessages) => ({
                    ...previousUnseenMessages,
                    [newMessage.senderId]: (previousUnseenMessages[newMessage.senderId] || 0) + 1,
                }));
            }
        });
    };

    const unsubscribeFromMessages = () => {
        socket?.off("newMessage");
    };

    useEffect(() => {
        subscribeToMessages();
        return unsubscribeFromMessages;
    }, [socket, selectedUser]);

    const value = {
        messages,
        setMessages,
        users,
        setUsers,
        selectedUser,
        setSelectedUser,
        getMessages,
        getUsers,
        unseenMessages,
        setUnseenMessages,
        sendMessage,
        subscribeToMessages,
        unsubscribeFromMessages,
    };

    return (
        <ChatContext.Provider value={value}>
            {children}
        </ChatContext.Provider>
    );
};
