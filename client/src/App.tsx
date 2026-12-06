// All pages (routes) of the app. To add a page: create it in src/pages/ and add a <Route> here.
// Wrap it in <RequireAuth> if only logged-in users may see it.
import { Route, Routes } from "react-router";
import { RequireAuth } from "./auth/AuthContext";
import { AppLayout } from "./components/layout/AppLayout";
import { ChatNotifier } from "./components/chat/ChatNotifier";
import { AdminPage } from "./pages/admin/AdminPage";
import { AdminSettlementsPage } from "./pages/AdminSettlementsPage";
import { ChatPage } from "./pages/ChatPage";
import { ChatsPage } from "./pages/ChatsPage";
import { CafesPage } from "./pages/CafesPage";
import { BookmarksPage } from "./pages/BookmarksPage";
import { CreatePartyPage } from "./pages/CreatePartyPage";
import { EditPartyPage } from "./pages/EditPartyPage";
import { HelpPage } from "./pages/HelpPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { LoginPage } from "./pages/LoginPage";
import { MyPartiesPage } from "./pages/MyPartiesPage";
import { MySettlementsPage } from "./pages/MySettlementsPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { PartyDetailPage } from "./pages/PartyDetailPage";
import { PartyListPage } from "./pages/PartyListPage";
import { NotFoundPage } from "./pages/placeholders";
import { ProfilePage } from "./pages/ProfilePage";
import { PublicProfilePage } from "./pages/PublicProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { VerifyEmailPage } from "./pages/VerifyEmailPage";

export function App() {
  return (
    <Routes>
      <Route
        element={
          <>
            <ChatNotifier /> {/* D: toasts for new chat messages anywhere in the app (FR-94) */}
            <AppLayout />
          </>
        }
      >
        {/* Guests can see these (SRS FR-09) */}
        <Route index element={<PartyListPage />} />
        <Route path="parties/:id" element={<PartyDetailPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="cafes" element={<CafesPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="users/:id" element={<PublicProfilePage />} />

        {/* Logged-in users only. `player` pages are not for admin accounts (moderation only). */}
        <Route path="notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
        <Route
          path="chats"
          element={
            <RequireAuth player>
              <ChatsPage />
            </RequireAuth>
          }
        />
        <Route
          path="create"
          element={
            <RequireAuth player>
              <CreatePartyPage />
            </RequireAuth>
          }
        />
        <Route
          path="parties/:id/edit"
          element={
            <RequireAuth>
              <EditPartyPage />
            </RequireAuth>
          }
        />
        <Route
          path="parties/:id/chat"
          element={
            <RequireAuth player>
              <ChatPage />
            </RequireAuth>
          }
        />
        <Route
          path="my-parties"
          element={
            <RequireAuth player>
              <MyPartiesPage />
            </RequireAuth>
          }
        />
        <Route
          path="bookmarks"
          element={
            <RequireAuth player>
              <BookmarksPage />
            </RequireAuth>
          }
        />
        <Route
          path="settlements"
          element={
            <RequireAuth player>
              <MySettlementsPage />
            </RequireAuth>
          }
        />
        <Route
          path="profile"
          element={
            <RequireAuth>
              <ProfilePage />
            </RequireAuth>
          }
        />

        {/* Admins only */}
        <Route
          path="admin"
          element={
            <RequireAuth admin>
              <AdminPage />
            </RequireAuth>
          }
        />

        <Route
          path="admin/settlements"
          element={
            <RequireAuth admin>
              <AdminSettlementsPage />
            </RequireAuth>
          }
        />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
