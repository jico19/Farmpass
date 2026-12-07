import { useState, useId } from "react";
import AnimatedCollapse from '../../../../components/motion/AnimatedCollapse';
import AnimatedReveal from '../../../../components/motion/AnimatedReveal';

const CATEGORIES = [
  {
    title: "Getting Started",
    items: [
      {
        q: "What is FarmPass?",
        a: "FarmPass is the official livestock transport permitting portal for the Sariaya Municipal Agriculture Office. It processes transport applications, validates documentary requirements, and issues digital permits with QR verification."
      },
      {
        q: "Who can use FarmPass?",
        a: "Licensed traders, haulers, and livestock owners transporting animals in Sariaya can use FarmPass. Users register an account and attach valid credentials to apply."
      },
      {
        q: "Is FarmPass free to use?",
        a: "Creating an account is free. You only pay official municipal permit fees once your application is reviewed and approved."
      },
    ],
  },
  {
    title: "Documents & Requirements",
    items: [
      {
        q: "What documents do I need?",
        a: "Required documents: Handler's License, Transport Carrier Registration, Trader's Pass, Certificate of Inspection (CIS), and Barangay Endorsement (Pagpapatunay, required only for transport outside Sariaya). All files must be in PDF, JPG, or PNG format under 10MB each."
      },
      {
        q: "How long are documents valid?",
        a: "Handler's License and Transport Carrier Registration must be active. The Trader's Pass must be within 60 days of issuance. Always verify document validity before submitting."
      },
    ],
  },
  {
    title: "Application Process",
    items: [
      {
        q: "How long does approval take?",
        a: "15 to 30 minutes during regular office hours (Monday to Friday, 8:00 AM to 5:00 PM). Staff review your application after our system reads your uploaded documents. You receive SMS updates at each step."
      },
      {
        q: "Can I track my application?",
        a: "Sign in and open \"My Applications\" or enter your SMS tracking number to check your status: Submitted, Under Review, Approved (Payment Pending), or Released."
      },
      {
        q: "What if my application is rejected?",
        a: "You will receive an SMS explaining why it was rejected. Fix the flagged items and submit an updated application. Rejected applications have no fees; you only pay after approval."
      },
    ],
  },
  {
    title: "Fees & Payment",
    items: [
      {
        q: "How much does a permit cost?",
        a: "Standard permit fees:\n• Veterinary Health Certificate: ₱50\n• Transportation Pass: ₱50\n• Local Transport Permit (Sariaya): ₱50\n\nTotal: ₱150 per application."
      },
      {
        q: "What payment methods are accepted?",
        a: "Online: GCash, Maya, and credit/debit card (via Xendit)\nCash Merchant (QR Ph): Generate a QR Ph code in your checkout page and pay in cash at any participating local store or e-wallet merchant"
      },
      {
        q: "When do I need to pay?",
        a: "Payment is required only after your application has been reviewed and approved by the Municipal Agriculture Office and Provincial Veterinarian. If your application is rejected or requires revisions, you pay nothing."
      },
    ],
  },
  {
    title: "Data Privacy & Protection",
    items: [
      {
        q: "Is my data protected and what is it used for?",
        a: "All data collected in FarmPass is protected under the Data Privacy Act of 2012 (Republic Act No. 10173). Your information is used only for municipal livestock transport operations, biosecurity checks, and issuing permits. Your data is never sold or shared with unauthorized third parties."
      },
      {
        q: "How is my personal information secured?",
        a: "Your personal records, including mobile numbers, farm details, and uploaded documents, are encrypted and stored safely. Only authorized Municipal Agriculture Office (MAO) and Provincial Veterinary Office (OPV) staff can view them."
      },
      {
        q: "Can I access or export my personal data?",
        a: "Yes. Under the Data Privacy Act of 2012, registered users can view their documents, check permit activity, and request a downloadable copy of their personal data at any time."
      },
    ],
  },
  {
    title: "Technical",
    items: [
      {
        q: "Can I use this on my phone?",
        a: "FarmPass runs on smartphones, tablets, and desktop computers. You can also add it to your mobile home screen for quick access in the field."
      },
      {
        q: "Do I need an internet connection at checkpoint scans?",
        a: "Checkpoints can verify the authenticity of issued permits instantly by scanning the embedded QR code on your printed or digital permit document."
      },
    ],
  },
];

function AccordionItem({ item, isOpen, onToggle }) {
  const id = useId();

  return (
    <div className={`bg-white border rounded-lg transition-[border-color] duration-150 ease-smooth motion-reduce:transition-none overflow-hidden
      ${isOpen ? "border-green-700" : "border-stone-200"}`}>

      <button type="button" onClick={onToggle} id={`${id}-trigger`} aria-expanded={isOpen} aria-controls={`${id}-answer`}
        className={`w-full flex items-center justify-between gap-4 px-5 py-4 bg-transparent border-none cursor-pointer text-left
          font-jakarta text-sm sm:text-base font-semibold transition-[color,background-color,opacity] duration-150 ease-smooth motion-reduce:transition-none hover-only:hover:bg-green-50/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-700 box-border
          ${isOpen ? "text-green-800" : "text-stone-900"}`}>
        <span>{item.q}</span>

        {/* +/× icon */}
        <div aria-hidden="true" className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 relative transition-transform duration-150 ease-smooth motion-reduce:transition-none
          ${isOpen ? "rotate-45 bg-green-50 text-green-800" : "bg-stone-100 text-stone-500"}`}>
          <span className="text-base leading-none font-medium">+</span>
        </div>
      </button>

      {/* Animated answer */}
      <AnimatedCollapse open={isOpen} id={`${id}-answer`} aria-labelledby={`${id}-trigger`}>
        <div className="overflow-hidden">
          <div className="px-5 pb-5 pt-1 border-t border-stone-100">
            {item.a.split("\n").filter(l => l.trim()).map((line, i) => (
              <p key={i} className="font-jakarta text-xs sm:text-sm text-stone-600 leading-relaxed mt-2 mb-0">{line}</p>
            ))}
          </div>
        </div>
      </AnimatedCollapse>
    </div>
  );
}

function Category({ cat }) {
  const [openIndex, setOpenIndex] = useState(null);

  return (
    <AnimatedReveal>
      <h2 className="font-archivo text-xl sm:text-2xl font-bold text-stone-900 tracking-tight mb-3 pb-2 border-b border-stone-200 flex items-center justify-between">
        <span>{cat.title}</span>
        <span className="text-xs font-jakarta font-normal text-stone-500">{cat.items.length} questions</span>
      </h2>
      <div className="flex flex-col gap-2">
        {cat.items.map((item, i) => (
          <AccordionItem key={i} item={item} isOpen={openIndex === i}
            onToggle={() => setOpenIndex(openIndex === i ? null : i)} />
        ))}
      </div>
    </AnimatedReveal>
  );
}

export default function FAQsAccordion() {
  return (
    <section className="bg-brand-bg pt-16 pb-8 relative overflow-hidden max-[640px]:pt-12 max-[640px]:pb-6">



      <div className="max-w-[65rem] mx-auto px-8 flex flex-col gap-10 max-[640px]:px-5">
        {CATEGORIES.map((cat, i) => <Category key={i} cat={cat} />)}
      </div>
    </section>
  );
}
