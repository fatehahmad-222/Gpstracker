import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";

import { unregisterPushToken } from "@/lib/notifications";
import { supabase } from "@/lib/supabase";
import { clearQueue } from "@/lib/tracking/db";
import { stopBackgroundTracking } from "@/lib/tracking/controller";

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const receivedAuthEvent = useRef(false);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted || receivedAuthEvent.current) return;
      setSession(data.session ?? null);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      receivedAuthEvent.current = true;
      setSession(nextSession);
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session) supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();

    const subscription = AppState.addEventListener("change", (state) => {
      if (!session) return;
      if (state === "active") supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    });

    return () => subscription.remove();
  }, [session]);

  const signIn = useCallback(async (email: string, password: string) => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const result = await Promise.race([
        supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        }),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () =>
              reject(
                new Error(
                  "Sign in is taking too long. Check your connection and try again."
                )
              ),
            20_000
          );
        }),
      ]);

      if (result.error) throw new Error(result.error.message);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await stopBackgroundTracking();
    } catch {
      // Best-effort cleanup: signing out must still work offline.
    }
    try {
      await unregisterPushToken();
    } catch {
      // Ignore: the local session is still cleared below.
    }
    try {
      await clearQueue();
    } catch {
      // Ignore.
    }
    await supabase.auth.signOut().catch(() => undefined);
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({ session, user: session?.user ?? null, loading, signIn, signOut }),
    [session, loading, signIn, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
