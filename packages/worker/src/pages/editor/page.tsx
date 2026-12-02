import { useAppState } from "#/app/state.ts";
import RightSidebar from "#/components/debug/RightSidebar.tsx";
import FileEditor from "#/components/editor/FileEditor.tsx";
import FontSelect from "#/components/editor/FontSelect.tsx";
import ErrorBoundary from "#/components/ErrorBoundary.tsx";
import SettingsMenu from "#/components/settings/SettingsMenu.tsx";
import ThemeToggle from "#/components/ThemeToggle.tsx";
import { Toaster } from "#/components/Toaster.tsx";
import Tooltip from "#/components/Tooltip.tsx";

export default function Page() {
  const { user } = useAppState();

  return (
    <>
      <div class="flex flex-1 min-h-0 overflow-clip">
        <main class="relative flex flex-1 flex-col min-h-0 @container text-ink">
          <ErrorBoundary>
            <FileEditor
              trailing={
                <>
                  <FontSelect />
                  <ThemeToggle />
                  {user && <SettingsMenu user={user} />}
                </>
              }
            />
          </ErrorBoundary>
        </main>
        <RightSidebar />
      </div>
      <Toaster />
      <Tooltip />
    </>
  );
}
