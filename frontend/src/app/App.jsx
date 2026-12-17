import { Link, Route, Routes } from 'react-router';
import Layout from '../components/Layout.jsx';
import Notice from '../components/Notice.jsx';
import LoginPage from '../features/auth/LoginPage.jsx';
import RegisterPage from '../features/auth/RegisterPage.jsx';
import RequireRole from '../features/auth/RequireRole.jsx';
import CheckoutPage from '../features/booking/CheckoutPage.jsx';
import EventPage from '../features/booking/EventPage.jsx';
import MyBookingsPage from '../features/bookings/MyBookingsPage.jsx';
import EventListPage from '../features/events/EventListPage.jsx';
import CreateEventPage from '../features/organizer/CreateEventPage.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<EventListPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="events/:eventId" element={<EventPage />} />
        <Route element={<RequireRole role="customer" />}>
          <Route path="checkout/:holdId" element={<CheckoutPage />} />
          <Route path="bookings" element={<MyBookingsPage />} />
        </Route>
        <Route element={<RequireRole role="organizer" />}>
          <Route path="organizer" element={<CreateEventPage />} />
        </Route>
        <Route path="*" element={<Notice tone="empty" title="Page not found"><Link to="/">Back to events</Link></Notice>} />
      </Route>
    </Routes>
  );
}
