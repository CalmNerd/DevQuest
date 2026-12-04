"use client"

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import {
  Home,
  TrendingUp,
  Search,
  Filter,
  Github,
  Star,
  GitFork,
  Code,
} from 'lucide-react'

interface SidebarNavItem {
  title: string
  href: string
  icon: React.ReactNode
  description: string
}

export default function RepositorySidebar() {
  const pathname = usePathname()
  const { state, isMobile, setOpenMobile } = useSidebar()

  const navigationItems: SidebarNavItem[] = [
    {
      title: 'Home',
      href: '/repositories',
      icon: <Home className="h-4 w-4" />,
      description: 'Repository overview and search'
    },
    {
      title: 'Explore',
      href: '/repositories/explore',
      icon: <Filter className="h-4 w-4" />,
      description: 'Filter repositories by language, topic, stars and more'
    },
    {
      title: 'Trending',
      href: '/repositories/trending',
      icon: <TrendingUp className="h-4 w-4" />,
      description: 'Most stars gained over 1, 7 or 30 days'
    },
    {
      title: 'GitHub Trending',
      href: '/repositories/github-trending',
      icon: <Search className="h-4 w-4" />,
      description: "GitHub's own trending page"
    }
  ]

  // Close mobile sidebar when navigation occurs
  const handleNavClick = () => {
    if (isMobile) {
      setOpenMobile(false)
    }
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-1 py-3">
          <Link href="/" className='size-7' onClick={handleNavClick}>
            <Github className="" />
          </Link>
          <AnimatePresence mode="wait">
            {state === "expanded" && (
              <motion.div
                key="header-text"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.2, ease: "easeInOut" }}
                className="w-full font-semibold flex items-center justify-between gap-2">
                <Link href="/" onClick={handleNavClick}>
                  <motion.span>
                    DevQuest
                  </motion.span>
                </Link>
                {/* Show trigger on desktop, hide on mobile (Sheet has built-in close) */}
                {!isMobile && <SidebarTrigger />}
              </motion.div>

            )}
          </AnimatePresence>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {navigationItems.map((item) => {
                const isActive = pathname === item.href

                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      tooltip={item.title}
                    >
                      <Link href={item.href} onClick={handleNavClick}>
                        {item.icon}
                        <AnimatePresence mode="wait">
                          {state === "expanded" && (
                            <motion.span
                              key={`nav-${item.href}`}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: -10 }}
                              transition={{ duration: 0.2, ease: "easeInOut" }}
                            >
                              {item.title}
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className='px-0'>
        <SidebarGroup>
          <AnimatePresence mode="wait">
            {state === "expanded" && (
              <motion.div
                key="quick-access-label"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.2, ease: "easeInOut" }}
              >
                <SidebarGroupLabel>Quick Access</SidebarGroupLabel>
              </motion.div>
            )}
          </AnimatePresence>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip="Most Starred"
                >
                  <Link href="/repositories?q=stars:>1000" onClick={handleNavClick}>
                    <Star className="h-4 w-4" />
                    <AnimatePresence mode="wait">
                      {state === "expanded" && (
                        <motion.span
                          key="most-starred"
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          transition={{ duration: 0.2, ease: "easeInOut" }}
                        >
                          Most Starred
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip="Most Forked"
                >
                  <Link href="/repositories?q=forks:>100" onClick={handleNavClick}>
                    <GitFork className="h-4 w-4" />
                    <AnimatePresence mode="wait">
                      {state === "expanded" && (
                        <motion.span
                          key="most-forked"
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          transition={{ duration: 0.2, ease: "easeInOut" }}
                        >
                          Most Forked
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip="By Language"
                >
                  <Link href="/repositories?q=language:javascript" onClick={handleNavClick}>
                    <Code className="h-4 w-4" />
                    <AnimatePresence mode="wait">
                      {state === "expanded" && (
                        <motion.span
                          key="by-language"
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          transition={{ duration: 0.2, ease: "easeInOut" }}
                        >
                          By Language
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarFooter>
    </Sidebar>
  )
}
