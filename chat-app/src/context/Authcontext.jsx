import { createContext , useState, useEffect} from "react";
import axios from "axios";
import toast from "react-hot-toast";
import {io} from "socket.io-client";

const backendUrl = import.meta.env.VITE_BACKEND_URL;
axios.defaults.baseURL = backendUrl;

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {

    const [token, setToken] = useState(localStorage.getItem("token") || null);
    const [authUser, setAuthUser] = useState( null);
    const [onlineUsers, setOnlineUsers] = useState([]);
    const [socket, setSocket] = useState(null);


//check the user data and check if the youser is authenticated or not anc connect the socket if authenticated

    const checkAuth = async () => {
        try {
            
                const { data } = await axios.get("/api/auth/check", {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                })
                if(data.success){
                    setAuthUser(data.user);
                    connectSocket(data.user);
                }}catch(error){
                    toast.error("Error checking authentication");
        }}
//login function to handle socket connection and handle authentication 

        const login = async (state , credentials) => {
            try{
                const { data } = await axios.post(`/api/auth/${state}`, credentials);
                if(data.success){
                    setAuthUser(data.user);
                    connectSocket(data.user);
                axios.defaults.headers.common["Authorization"] = `Bearer ${data.token}`;
                setToken(data.token);
                localStorage.setItem("token", data.token);
                toast.success(data.message);
                }else{
                    toast.error(data.message);
                }
            }catch(error){
                toast.error(error.response?.data?.message || "Error logging in");
            }
        }

        //logout function to handle logout and disconnect the socket and clear the user data and token
        const logout = async () => {
            localStorage.removeItem("token");
            setToken(null);
            setAuthUser(null);
            setOnlineUsers([]);
            axios.defaults.headers.common["Authorization"] = null;
            toast.success("Logged out successfully");
            socket?.disconnect();
        }

        //update the user profile
        const updateProfile = async (body) => {
            try{
                const {data} = await axios.put("/api/auth/update-profile", body, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                });
                if(data.success){
                    setAuthUser(data.user);
                    toast.success("Profile updated successfully");
                }else{
                    toast.error(data.message);
                }
            }catch(error){
                toast.error(error.response?.data?.message || "Error updating profile");
            }
        }


        //connect soket function to handle socket connection and inline users upadate 
        const connectSocket = (userData) => {
        if(!userData) return;

        if (socket?.connected) {
            socket.disconnect();
        }

        const newSocket = io(backendUrl, {
            query: { userId: userData._id },
            transports: ["websocket"],
        });

        newSocket.on("connect", () => {
            setSocket(newSocket);
        });

        newSocket.on("getOnlineUsers", (userIds) => {
            setOnlineUsers(userIds);
        });

        newSocket.connect();
    }


        useEffect(() => {
            if(token){
                axios.defaults.headers.common["token"] = token;
                checkAuth();
            }
        }, [])

                

    const value = {
        axios,
        token,
        setToken,
        authUser,
        setAuthUser,
        onlineUsers,
        setOnlineUsers,
        socket,
        setSocket,
        login,
        logout,
        updateProfile,
        checkAuth
    }
    

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    )}
