import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import Logo from '../components/ui/Logo';
import LegalLinks from '../components/ui/LegalLinks';

const UPDATED = '22 December 2026';
const CONTACT_URL = 'https://prahladsingh.in';

const Contact = () => (
  <a href={CONTACT_URL} className="text-brand-300 underline">prahladsingh.in</a>
);

const Section = ({ title, children }) => (
  <section className="mt-8">
    <h2 className="text-lg font-semibold text-white mb-2 tracking-tight">{title}</h2>
    <div className="space-y-3 text-sm text-gray-300 leading-relaxed [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5">
      {children}
    </div>
  </section>
);

const LegalLayout = ({ title, children }) => {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} | ShareVault`;
    window.scrollTo(0, 0);
    return () => { document.title = previous; };
  }, [title]);

  return (
    <div className="min-h-screen bg-vault-dark app-backdrop">
      <header className="h-16 px-4 sm:px-6 flex items-center border-b border-vault-border/60 bg-vault-panel/80">
        <Link to="/" aria-label="ShareVault home"><Logo size={36} className="!gap-2.5" wordmarkClassName="text-lg" /></Link>
      </header>
      <main className="max-w-3xl mx-auto px-5 py-10">
        <h1 className="text-3xl font-bold text-white tracking-tight">{title}</h1>
        <p className="text-sm text-gray-500 mt-2">Last updated: {UPDATED}</p>
        {children}
        <LegalLinks className="mt-12 pt-6 border-t border-vault-border/60" />
      </main>
    </div>
  );
};

export const PrivacyPage = () => (
  <LegalLayout title="Privacy Policy">
    <Section title="Who we are">
      <p>ShareVault is a file sharing service run by Prahlad Singh in India. For any privacy question, get in touch through <Contact />.</p>
    </Section>
    <Section title="What we collect">
      <ul>
        <li><strong>Account:</strong> your name, email address and password. The password is stored only as a secure hash.</li>
        <li><strong>Google sign-in, if you use it:</strong> your name, email address, profile photo and Google account ID. We do not get your Google password, and we do not access your Gmail, Drive or contacts.</li>
        <li><strong>Files:</strong> the files you upload, with their names, sizes, types, folders, tags and link settings.</li>
        <li><strong>Devices:</strong> the browser details and IP address of each device you sign in from, so you can review and sign out your devices.</li>
        <li><strong>Visits to shared links:</strong> the time, country, device type and browser. The file's owner can see these. We work out the country from the IP address and do not show the IP address to the owner.</li>
        <li><strong>Server logs:</strong> IP addresses, browser details and pages requested, used for security and fixing problems.</li>
        <li><strong>Things you send us:</strong> file reports, and the name you choose to give when sending files through a request link.</li>
      </ul>
    </Section>
    <Section title="How we use it">
      <p>We use this information to run ShareVault: signing you in, storing and sharing your files, scanning for viruses, showing link stats, sending emails about your account, and preventing abuse. We do not sell your data or use it for advertising. Information from Google is used only to sign you in and create your account.</p>
    </Section>
    <Section title="Who can see your files">
      <p>Anyone who has a file's link can open it, unless you set a password. Visitors also see your name as the person who shared it. An administrator may open or remove a file to handle a report or keep the service safe.</p>
      <p>With end-to-end encryption turned on, the file is locked in your browser and we cannot read what is inside. We can still see its name and size.</p>
    </Section>
    <Section title="Services we rely on">
      <ul>
        <li>Hosting and database providers, which store the data described above</li>
        <li>An email provider, for account emails and links you choose to email</li>
        <li>Google, for Google sign-in and web fonts</li>
        <li>Razorpay, if you buy a paid plan. We do not receive or store your card details</li>
      </ul>
    </Section>
    <Section title="How long we keep it">
      <ul>
        <li>Files are deleted soon after their expiry time, or when you delete them. We keep a record of the deletion, including the file's name and size.</li>
        <li>Link visit details are kept for up to 90 days, or until the file is deleted.</li>
        <li>Notifications are kept for 30 days, and server logs for up to 30 days.</li>
        <li>Account details are kept until your account is deleted.</li>
      </ul>
    </Section>
    <Section title="Cookies and browser storage">
      <p>We use one cookie to keep you signed in. Your browser also stores your sign-in details, your chosen theme, and the keys of files you encrypted on that device. We do not use advertising or tracking cookies.</p>
    </Section>
    <Section title="Your choices">
      <p>You can change your name, delete files and sign out devices inside ShareVault. To get a copy of your data, correct it, or delete your account, contact us through <Contact />. You can also remove ShareVault's access in your Google account settings.</p>
    </Section>
    <Section title="Changes">
      <p>If this policy changes, we will update this page and the date at the top.</p>
    </Section>
  </LegalLayout>
);

export const TermsPage = () => (
  <LegalLayout title="Terms of Service">
    <Section title="Using ShareVault">
      <p>ShareVault lets you upload files and share them with a link. By using it, you agree to these terms. You are responsible for your account and for keeping your password safe.</p>
    </Section>
    <Section title="Your files">
      <p>Your files stay yours. You give us permission only to store, process and deliver them so the service works. Share only files you have the right to share.</p>
    </Section>
    <Section title="What is not allowed">
      <ul>
        <li>Viruses, malware, phishing or scams</li>
        <li>Illegal content, including any sexual content involving children</li>
        <li>Files that break someone's copyright or privacy</li>
        <li>Harassment, threats or spam</li>
        <li>Attacking the service or getting around its limits</li>
      </ul>
      <p>Anyone can report a file from its share page. We may remove files or close accounts that break these rules.</p>
    </Section>
    <Section title="Expiry and backups">
      <p>Files are deleted when they expire, and deleted files cannot be recovered. ShareVault is not a backup service, so always keep your own copy. If you lose the link to an end-to-end encrypted file, nobody can open it, including us.</p>
    </Section>
    <Section title="Paid plans">
      <p>If a paid plan is offered, it is a one-time payment for the period shown and does not renew by itself. For a payment problem, contact us through <Contact />.</p>
    </Section>
    <Section title="No guarantees">
      <p>ShareVault is provided as it is. We try to keep it running and safe, but we cannot promise it will always be available or free of errors. Virus scanning does not catch everything. As far as the law allows, we are not responsible for losses from using the service.</p>
    </Section>
    <Section title="Changes and contact">
      <p>We may update these terms, and will change the date at the top when we do. Questions? Reach us through <Contact />.</p>
    </Section>
  </LegalLayout>
);
