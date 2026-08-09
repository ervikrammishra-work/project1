import { createContext } from "react";
import { useState, useContext ,useEffect} from "react";
import { AuthContext } from "./Authcontext.jsx";
import toast from "react-hot-toast";

export const ChatContext = createContext();

export const ChatProvider = ({ children }) => {

    const [messages, setMessages] = useState([]);
    const [users , setUsers] = useState([]);
    const [selectedUser , setSelectedUser] = useState(null);
    const [unseenMessages , setUnseenMessages] = useState({});

    const{ socket , axios} = useContext(AuthContext) ;

    //function to get all users for sidebar 

    const getUsers = async () => {
        try{
           const {data} = await axios.get("/api/messages/users", {
               headers: {
                   Authorization: `Bearer ${localStorage.getItem("token") || ""}`,
               },
           });
           if(data.success){
               setUsers(data.users || []);
               setUnseenMessages(data.unseenMessages || {});
           }
        } catch (error) {
            toast.error("Error fetching users");
            console.error("Error fetching users:", error);
        }
    };

    const getMessages = async (userId) => {
        try{
            const {data} = await axios.get(`/api/messages/${userId}`, {
                headers: {
                    Authorization: `Bearer ${localStorage.getItem("token") || ""}`,
                },
            });
            if(data.success){
                setMessages(data.messages || []);
            }
        } catch (error) {
            toast.error("Error fetching messages");
            console.error("Error fetching messages:", error);
        }
    }

    const sendMessage = async (messageData) => {
        try{
            const {data} = await axios.post(`/api/messages/send/${selectedUser._id}`, messageData, {
                headers: {
                    Authorization: `Bearer ${localStorage.getItem("token") || ""}`,
                },
            });
            if(data.success){
                setMessages(prevMessages => [...prevMessages, data.newMessage]);
            }
        } catch (error) {
            toast.error("Error sending message");
            console.error("Error sending message:", error);
        }
    };

    //function to subscribe to message selected user 
    const subscribeToMessages = (userId) => {
        if(!socket) return;
        socket.on("newMessage", (newMessage) => {
            if(selectedUser && newMessage.senderId === selectedUser._id){
                newMessage.seen = true ;
                setMessages(prevMessages => [...prevMessages, newMessage]);
                axios.put(`/api/messages/seen/${selectedUser._id}`);
            }else{
                setUnseenMessages((prevUnseenMessages) => ({
                    ...prevUnseenMessages,
                    [newMessage.senderId]: (prevUnseenMessages[newMessage.senderId] || 0) + 1
                }));
            }
        });
    };

    const unsubscribeFromMessages = () => {
        if(!socket) return;
        socket.off("newMessage");
    }

    useEffect(() => {
        subscribeToMessages();
        return () => {
            unsubscribeFromMessages();
        };
    },[socket, selectedUser]);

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
        unsubscribeFromMessages
    }
    return (
        <ChatContext.Provider value={value}>
            {children}
        </ChatContext.Provider>
    )
}