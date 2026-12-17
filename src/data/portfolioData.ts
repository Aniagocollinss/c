import type { NavItem, Skill, Project, Artwork } from '../types';

export const navItems: NavItem[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'engineering', label: 'Engineering', icon: 'engineering' },
  { id: 'webdev', label: 'Web Dev', icon: 'webdev' },
  { id: 'art', label: 'Art', icon: 'art' },
  { id: 'chess', label: 'Chess', icon: 'chess' },
];

export const engineeringTools: string[] = [
  'AutoCAD',
  'SolidWorks',
  'P&ID',
  'Welding',
  'Painting',
];

export const webStack: string[] = ['HTML', 'CSS', 'JavaScript', 'React', 'Tailwind', 'Git'];

export const skills: Skill[] = [
  { name: 'HTML', level: 95 },
  { name: 'CSS', level: 90 },
  { name: 'JavaScript', level: 85 },
  { name: 'React', level: 80 },
  { name: 'Tailwind', level: 80 },
  { name: 'Git', level: 75 },
];

export const projects: Project[] = [
  { title: 'Portfolio Website', stack: 'React · Tailwind' },
  { title: 'Task Manager', stack: 'React · Tailwind' },
  { title: 'Weather App', stack: 'React · API' },
  { title: 'E-commerce UI', stack: 'React · Tailwind' },
];

export const artworks: Artwork[] = [
  { title: 'Portrait Study', gradient: 'from-stone-500 to-stone-800' },
  { title: 'Sunset Figure', gradient: 'from-orange-500 to-purple-800' },
  { title: 'Classic Car', gradient: 'from-slate-400 to-slate-700' },
  { title: 'City Silhouette', gradient: 'from-blue-500 to-slate-900' },
  { title: 'Manga Study', gradient: 'from-zinc-500 to-zinc-800' },
  { title: 'Hands Study', gradient: 'from-neutral-400 to-neutral-700' },
];
