import Link from "next/link";
import { ArrowRight, BusFront, CarFront, Route } from "lucide-react";

const services = [
  {
    href: "/request/car-service",
    title: "Off-site booking",
    description: "Request a vehicle and driver for work travel.",
    icon: CarFront,
  },
  {
    href: "/request/overtime",
    title: "Overtime transport",
    description: "Arrange a ride home after overtime or holiday work.",
    icon: BusFront,
  },
  {
    href: "/request/track",
    title: "Track request",
    description: "Check your trip status using a Microsoft Teams link.",
    icon: Route,
  },
];

export function PublicRequestLanding() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 md:py-10 lg:grid lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-16 lg:py-12">
      <header>
        <h1 className="max-w-[17em] text-balance text-[32px] font-extrabold leading-[1.07] tracking-[-0.04em] text-ink md:text-[40px] lg:max-w-[11em] lg:text-[48px]">
          Where are you going today?
        </h1>
        <p className="mt-2.5 max-w-sm text-[15px] leading-snug text-gray-600 md:mt-3 md:text-base">
          Book company transport for work or check an existing trip.
        </p>
      </header>

      <nav aria-label="Transport services" className="mt-5 grid gap-2.5 md:mt-7 md:grid-cols-3 md:gap-4 lg:mt-0 lg:grid-cols-1 lg:gap-3">
        {services.map(({ href, title, description, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group grid min-h-20 min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl border border-gray-200 bg-white px-4 py-3.5 motion-safe:transition-colors hover:border-brand-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:grid-cols-[minmax(0,1fr)_auto] md:content-start md:gap-y-3 md:p-5 lg:min-h-28 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:content-center lg:gap-x-5 lg:px-6"
          >
            <span className="grid size-10 place-items-center rounded-xl bg-gray-50 text-gray-600 motion-safe:transition-colors group-hover:bg-brand-50 group-hover:text-brand-700 group-focus-visible:text-brand-700 md:size-12">
              <Icon size={24} aria-hidden="true" />
            </span>
            <span className="min-w-0 md:col-span-2 md:row-start-2 lg:col-span-1 lg:row-start-1 lg:col-start-2">
              <span className="block text-[15px] font-bold leading-tight text-ink md:text-lg">{title}</span>
              <span className="mt-1 block max-w-[20rem] text-[13px] leading-snug text-gray-600 md:text-sm">{description}</span>
            </span>
            <ArrowRight size={18} aria-hidden="true" className="text-gray-500 group-hover:text-brand-700 group-focus-visible:text-brand-700 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 md:col-start-2 md:row-start-1 lg:col-start-3" />
          </Link>
        ))}
      </nav>
    </div>
  );
}
