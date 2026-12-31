import { useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import type { CategoryCode, CategoryDefinition } from '../types/news';
import { validateNewsletterEmail } from '../utils/newsLogic';

interface FooterProps {
  categories: CategoryDefinition[];
  onSelectCategory: (code: CategoryCode) => void;
}

export function Footer({ categories, onSelectCategory }: FooterProps) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [subscribedEmail, setSubscribedEmail] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const result = validateNewsletterEmail(email);
    if (!result.valid) {
      setError(result.error);
      return;
    }
    setError(null);
    setSubscribedEmail(email.trim());
    setEmail('');
  };

  return (
    <footer className="mt-14 border-t-2 border-[#66001F] bg-[#FFD8BE]/55">
      <div className="mx-auto max-w-[1320px] px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          {/* Masthead Summary */}
          <div className="lg:col-span-4">
            <p className="font-editorial text-2xl font-bold text-[#231115]">The Meridian</p>
            <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-[#4F3238]">
              Independent journalism delivering global perspectives, trusted reporting, and in-depth
              insights into the stories shaping our world.
            </p>
          </div>

          {/* Section Index */}
          <div className="lg:col-span-4">
            <h3 className="text-xs font-bold tracking-wide text-[#66001F]">Sections</h3>
            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-[#231115]">
              {categories.map((cat) => (
                <li key={cat.code}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCategory(cat.code);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="transition-colors hover:text-[#66001F] hover:underline underline-offset-4"
                  >
                    <span>{cat.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Morning Briefing Form */}
          <div className="lg:col-span-4">
            <h3 className="text-xs font-bold tracking-wide text-[#66001F]">Morning Briefing</h3>
            <p className="mt-2 text-sm text-[#4F3238]">
              Receive five essential dispatches from our global editors every weekday at 06:30 UTC.
            </p>

            {subscribedEmail ? (
              <div
                role="status"
                className="mt-4 flex items-start gap-2.5 rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] p-3.5 text-sm text-[#231115]"
              >
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#66001F]" aria-hidden="true" />
                <div>
                  <p className="font-semibold">You are subscribed.</p>
                  <p className="mt-0.5 text-xs text-[#5C3A41]">
                    Tomorrow’s edition will be sent to {subscribedEmail}.
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="mt-4">
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <label htmlFor="newsletter-email" className="sr-only">
                    Email address for Morning Briefing
                  </label>
                  <input
                    id="newsletter-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="reader@domain.com"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'newsletter-error' : undefined}
                    className="h-10 flex-1 rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] placeholder:text-[#5C3A41]/75 focus:border-[#66001F] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="h-10 rounded-sm bg-[#66001F] px-5 text-xs font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016] whitespace-nowrap shrink-0"
                  >
                    Subscribe
                  </button>
                </div>
                {error && (
                  <p id="newsletter-error" role="alert" className="mt-2 text-xs font-medium text-[#66001F]">
                    {error}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>

        <div className="mt-8 flex flex-col items-start justify-between gap-2 border-t border-[#66001F]/20 pt-5 text-xs text-[#5C3A41] sm:flex-row sm:items-center">
          <span>© 2026 The Meridian Publishing Group. All rights reserved.</span>
          <span>Global Journalism · Unfiltered Perspectives · Trusted Reporting</span>
        </div>
      </div>
    </footer>
  );
}
