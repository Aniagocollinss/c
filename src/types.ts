export interface NavItem {
  id: string;
  label: string;
  icon: 'home' | 'engineering' | 'webdev' | 'art' | 'chess';
}

export interface Skill {
  name: string;
  level: number; // 0-100
}

export interface Project {
  title: string;
  stack: string;
}

export interface Artwork {
  title: string;
  gradient: string; // placeholder gradient in lieu of an uploaded image
}
