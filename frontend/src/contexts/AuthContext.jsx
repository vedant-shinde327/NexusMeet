import { HttpStatusCode } from "axios";
import { createContext, useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  setAuthSession,
  clearAuthSession,
  isSessionValid,
} from "../utils/withAuth.jsx";
import api from "../utils/app.js";

const AuthContext = createContext({});

export const AuthProvider = ({ children }) => {
  const [userData, setUserData] = useState(null);
  const navigate = useNavigate();

  const getUserProfile = useCallback(async () => {
    try {
      if (!isSessionValid()) return null;
      const response = await api.get("/api/auth/get_user_profile");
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
    const { token: _ignored, ...payload } = updatedData || {};
    const response = await api.put("/api/auth/update_user_profile", payload);
    if (response.data?.user) {
      if (response.data.user.name) {
        localStorage.setItem("userName", response.data.user.name);
      }
      setUserData(response.data.user);
    }
    return response.data;
  }, []);

  const handleRegister = useCallback(async (name, username, password) => {
    const request = await api.post("/api/auth/register", {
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
      const request = await api.post("/api/auth/login", {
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
        const request = await api.post("/api/auth/google-login", {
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

  const handleLogout = useCallback(async () => {
    try {
      if (localStorage.getItem("token")) {
        await api.post("/api/auth/logout");
      }
    } catch {
      // Proceed with local cleanup even if backend is unreachable
    } finally {
      clearAuthSession();
      setUserData(null);
      navigate("/auth", { replace: true });
    }
  }, [navigate]);

  const getHistoryOfUser = useCallback(async () => {
    const request = await api.get("/api/auth/get_all_activity");
    return request.data;
  }, []);

  const addToUserHistory = useCallback(async (meetingCode) => {
    const request = await api.post("/api/auth/add_to_activity", {
      meeting_code: meetingCode,
    });
    return request.data;
  }, []);

  const changeUserPassword = useCallback(
    async (currentPassword, newPassword) => {
      const response = await api.put("/api/auth/change_password", {
        currentPassword,
        newPassword,
      });
      if (response.data?.token) {
        setAuthSession(
          response.data.token,
          localStorage.getItem("userName") || undefined,
        );
      }
      return response.data;
    },
    [],
  );

  const data = useMemo(
    () => ({
      userData,
      setUserData,
      getHistoryOfUser,
      addToUserHistory,
      handleRegister,
      handleLogin,
      handleGoogleLogin,
      handleLogout,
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
      handleLogout,
      getUserProfile,
      updateUserProfile,
      changeUserPassword,
    ],
  );

  return <AuthContext.Provider value={data}>{children}</AuthContext.Provider>;
};

export default AuthContext;
