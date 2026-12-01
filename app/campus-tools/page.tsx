import { notFound } from "next/navigation";

// Temporarily disabled (INFOR-116): return 404 + noindex while keeping
// components/campus-tools and lib/campus-tools intact for future reactivation.
export default function CampusToolsPage() {
  notFound();
}
