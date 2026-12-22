import {
  BookOpen,
  Briefcase,
  Coins,
  LayoutDashboard,
  MapPin,
  Settings,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { CommerceModule } from "@/lib/commerceModuleRoles";

export type CommerceNavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  module: CommerceModule;
};

/** Pages du module Commerce, dans l'ordre du menu. */
export const COMMERCE_NAV: CommerceNavItem[] = [
  {
    to: "/commerce",
    label: "Vue d'ensemble",
    icon: LayoutDashboard,
    exact: true,
    module: "dashboard",
  },
  {
    to: "/commerce/appels-offres",
    label: "Appels d'offres",
    icon: Briefcase,
    module: "appels_offres",
  },
  { to: "/commerce/prix", label: "Base de prix", icon: Coins, module: "appels_offres" },
  { to: "/commerce/ce", label: "Croissance externe", icon: TrendingUp, module: "ce" },
  { to: "/commerce/catalogues", label: "Catalogues BPU", icon: BookOpen, module: "catalogues" },
  { to: "/commerce/fournisseurs", label: "Fournisseurs", icon: Users, module: "fournisseurs" },
  { to: "/commerce/prospection", label: "Prospection", icon: MapPin, module: "prospection" },
  { to: "/admin", label: "Administration", icon: Settings, module: "admin" },
];
