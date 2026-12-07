import { createLink } from '@tanstack/react-router';

import { NavItem } from '@/components/board/nav-item.tsx';
import { SidebarStatus } from '@/components/board/sidebar-status.tsx';
import { TabBar } from '@/components/board/tab-bar.tsx';

// The Board's navigation parts as router links: typed `to` and `params`,
// client-side navigation, preloading on hover, and `?mode=` kept
// (routes/__root.tsx). `activeProps={{ current: true }}` marks the page.

export const NavLink = createLink(NavItem);
export const TabLink = createLink(TabBar.Item);
export const StatusLink = createLink(SidebarStatus);
