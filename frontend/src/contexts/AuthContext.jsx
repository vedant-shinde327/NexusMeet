import axios, { HttpStatusCode } from "axios";
import { createContext, useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import server from "../environment.js";
import {
  setAuthSession,
  clearAuthSession,
  isSessionValid,
} from "../utils/withAuth";

const AuthContext = createContext({});

const client = axios.create({
  baseURL: `${server}/api/auth`,
});

export const AuthProvider = ({ children }) => {
  const [userData, setUserData] = useState(null);
  const navigate = useNavigate();

  const getUserProfile = useCallback(async () => {
    try {
      if (!isSessionValid()) return null;
      const token = localStorage.getItem("token");
      const response = await client.get("/get_user_profile", {
        params: { token },
      });
      return response.data;
    } catch (e) {
      if (e.response?.status === 401 || e.response?.status === 404) {
        clearAuthSession();
      }
      console.error("Failed to fetch profile:", e);
      return null;
    }
  }, []);

  const updateUserProfile = useCallback(async (updatedData) => {
    const token = localStorage.getItem("token");
    const response = await client.put("/update_user_profile", {
      token,
      ...updatedData,
    });
    return response.data;
  }, []);

  const handleRegister = useCallback(async (name, username, password) => {
    const request = await client.post("/register", {
      name,
      username,
      password,
    });

    if (request.status === HttpStatusCode.Created || request.status === 200) {
      return request.data.message;
    }
  }, []);

  const consumePostLoginRedirect = useCallback(() => {
    const savedRedirect = sessionStorage.getItem("postLoginRedirect");
    if (savedRedirect) {
      sessionStorage.removeItem("postLoginRedirect");
      return savedRedirect;
    }
    return "/home";
  }, []);

  const handleLogin = useCallback(
    async (username, password) => {
      const request = await client.post("/login", {
        username,
        password,
      });

      if (request.status === HttpStatusCode.Ok && request.data.token) {
        setAuthSession(request.data.token, request.data.name);

        if (request.data.name) {
          setUserData({
            name: request.data.name,
            username: request.data.username || username,
          });
        } else {
          const profile = await getUserProfile();
          if (profile) {
            localStorage.setItem("userName", profile.name);
            setUserData(profile);
          }
        }
        navigate(consumePostLoginRedirect(), { replace: true });
      }
      return request.data;
    },
    [consumePostLoginRedirect, getUserProfile, navigate],
  );

  const handleGoogleLogin = useCallback(
    async (credential) => {
      try {
        const request = await client.post("/google-login", {
          token: credential,
        });

        if (request.status === HttpStatusCode.Ok && request.data.token) {
          setAuthSession(request.data.token, request.data.name);

          if (request.data.name) {
            setUserData({
              name: request.data.name,
              username: request.data.username,
            });
          } else {
            const profile = await getUserProfile();
            if (profile) {
              localStorage.setItem("userName", profile.name);
              setUserData(profile);
            }
          }
          navigate(consumePostLoginRedirect(), { replace: true });
        }
        return request.data;
      } catch (error) {
        console.error("Google login backend error:", error);
        throw error;
      }
    },
    [consumePostLoginRedirect, getUserProfile, navigate],
  );

  const getHistoryOfUser = useCallback(async () => {
    const request = await client.get("/get_all_activity", {
      params: {
        token: localStorage.getItem("token"),
      },
    });
    return request.data;
  }, []);

  const addToUserHistory = useCallback(async (meetingCode) => {
    const request = await client.post("/add_to_activity", {
      token: localStorage.getItem("token"),
      meeting_code: meetingCode,
    });
    return request.data;
  }, []);

  const changeUserPassword = useCallback(async (currentPassword, newPassword) => {
    const token = localStorage.getItem("token");
    const response = await client.put("/change_password", {
      token,
      currentPassword,
      newPassword,
    });
    return response.data;
  }, []);

  const data = useMemo(
    () => ({
      userData,
      setUserData,
      getHistoryOfUser,
      addToUserHistory,
      handleRegister,
      handleLogin,
      handleGoogleLogin,
      getUserProfile,
      updateUserProfile,
      changeUserPassword,
    }),
    [
      userData,
      getHistoryOfUser,
      addToUserHistory,
      handleRegister,
      handleLogin,
      handleGoogleLogin,
      getUserProfile,
      updateUserProfile,
      changeUserPassword,
    ],
  );

  return <AuthContext.Provider value={data}>{children}</AuthContext.Provider>;
};

export default AuthContext;
