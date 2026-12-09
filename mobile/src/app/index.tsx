import { Redirect } from "expo-router";
import { View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState, Screen } from "@/components/ui/screen";
import { env, isConfigured, missingConfig } from "@/lib/env";
import { useApp } from "@/providers/app-provider";
import { useAuth } from "@/providers/auth-provider";

function BootstrapError({
  error,
  onRetry,
  onSignOut,
}: {
  error: Error | null;
  onRetry: () => Promise<unknown>;
  onSignOut: () => Promise<void>;
}) {
  const status = (error as { status?: number } | null)?.status;
  const message = error?.message || "The app could not load your workspace.";

  return (
    <Screen>
      <View className="flex-1 justify-center">
        <ErrorState
          title="Could not open your workspace"
          message={message}
          onRetry={() => {
            void onRetry();
          }}
          action={
            <Button
              variant="secondary"
              onPress={() => {
                void onSignOut();
              }}
            >
              Sign out
            </Button>
          }
        />
        {status ? (
          <AppText variant="tiny" className="mt-4 text-center">
            Status {status}
          </AppText>
        ) : null}
        <AppText variant="tiny" className="mt-1 px-8 text-center">
          Server: {env.apiUrl}
        </AppText>
      </View>
    </Screen>
  );
}

export default function Index() {
  const { stage, error, refresh } = useApp();
  const { signOut } = useAuth();

  if (!isConfigured) {
    return (
      <LoadingState
        label={`Missing configuration: ${missingConfig.join(", ")}`}
      />
    );
  }

  switch (stage) {
    case "login":
      return <Redirect href="/login" />;
    case "error":
      return <BootstrapError error={error} onRetry={refresh} onSignOut={signOut} />;
    case "unlinked":
      return <Redirect href="/onboarding/unlinked" />;
    case "consent":
      return <Redirect href="/onboarding/consent" />;
    case "enrollment":
      return <Redirect href="/onboarding/enrollment" />;
    case "blocked":
      return <Redirect href="/onboarding/blocked" />;
    case "main":
      return <Redirect href="/(tabs)/home" />;
    default:
      return <LoadingState label="Opening your workspace" />;
  }
}
