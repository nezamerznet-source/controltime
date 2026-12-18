import { redirect } from 'next/navigation';
// Compatibility with old bookmarks. Login and recovery now happen on the home page.
export function GET(){redirect('/');}
