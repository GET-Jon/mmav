import type { Metadata } from "next";
import styles from "./GetPage.module.css";

export const metadata: Metadata = {
  title: "GET | Applied AI, built around your work",
  description: "GET designs and builds practical AI systems that connect a business's knowledge to the work people need to get done.",
};

const projects = [
  ["01", "Lot Logic", "Dealer intelligence · active platform", "AI-assisted vehicle evaluation for independent dealers, bringing local market comps, deal economics, condition, and next steps into one focused workflow.", "LL", styles.pjx],
  ["02", "Can We Settle", "Settlement platform · product development", "A confidential settlement platform where parties enter their resolution parameters and an agreement can be reached automatically when their ranges overlap.", "CWS", styles.og],
  ["03", "Zachary Customs", "Intelligent operations · in development", "A connected shop platform that brings vehicle intake, expert judgment, estimates, parts, and scheduling into one practical workflow.", "ZC", styles.zc],
];
const people = [
  ["Naif Hajjar", "Founder · product and strategy", "https://static.wixstatic.com/media/c0b4bb_e02da0ce37b14a60bd72cc4102c1607c~mv2.jpg/v1/fill/w_443%2Ch_591%2Cfp_0.48_0.29%2Cq_90%2Cenc_avif%2Cquality_auto/c0b4bb_e02da0ce37b14a60bd72cc4102c1607c~mv2.jpg"],
  ["Jonathan Beirn", "Business development and delivery", "https://static.wixstatic.com/media/c0b4bb_7ec18ddf6b4f49929f361cc55d5aa992~mv2.jpg/v1/fill/w_444%2Ch_591%2Cq_90%2Cenc_avif%2Cquality_auto/c0b4bb_7ec18ddf6b4f49929f361cc55d5aa992~mv2.jpg"],
  ["Joshua Patterson", "Engineering", "https://static.wixstatic.com/media/c0b4bb_72a92b741965450bb169d9f2a9dbbf2d~mv2.jpg/v1/fill/w_443%2Ch_591%2Cq_90%2Cenc_avif%2Cquality_auto/c0b4bb_72a92b741965450bb169d9f2a9dbbf2d~mv2.jpg"],
];

export default function GetPage() {
  return <main className={styles.site}>
    <header className={styles.header}>
      <a className={styles.logo} href="#top" aria-label="GET home"><span>GET</span><small>RESOURCES<br/>GROUP</small></a>
      <nav className={styles.nav} aria-label="Main navigation"><a href="#work">Selected work</a><a href="#approach">Approach</a><a href="#team">People</a></nav>
      <a className={styles.headerCta} href="#contact">Start a conversation <span>↗</span></a>
    </header>

    <section className={styles.hero} id="top">
      <div className={styles.heroGrid} aria-hidden="true" />
      <div className={styles.heroCopy}>
        <p className={styles.eyebrow}><i/> APPLIED AI · DESIGNED FOR REAL WORK</p>
        <h1>Make your<br/>knowledge <em>work.</em></h1>
        <p className={styles.heroText}>We build AI tools around the way your business actually thinks, decides, and gets things done.</p>
        <a className={styles.purpleButton} href="#work">Explore what we build <span>↓</span></a>
      </div>
      <div className={styles.heroArt} role="img" aria-label="Business knowledge becoming useful work">
        <div className={styles.artOrbit}/><div className={styles.artOrbitTwo}/>
        <div className={styles.artNode}><span>GET</span><small>AI SYSTEMS</small></div>
        <div className={styles.artLabel + " " + styles.labelOne}><b>01</b><span>KNOWLEDGE</span></div>
        <div className={styles.artLabel + " " + styles.labelTwo}><b>02</b><span>JUDGMENT</span></div>
        <div className={styles.artLabel + " " + styles.labelThree}><b>03</b><span>ACTION</span></div>
        <div className={styles.artDot}/><p>PEOPLE STAY<br/>IN CONTROL.</p>
      </div>
      <div className={styles.heroFoot}><span>INDEPENDENT THINKING. PURPOSE-BUILT SYSTEMS.</span><span>CHARLESTON, SC <b>↘</b></span></div>
    </section>
    <div className={styles.ticker}><div className={styles.tickerTrack}><span>MAKE KNOWLEDGE USEFUL</span><b>✳</b><span>BUILD FOR THE WORK</span><b>✳</b><span>KEEP PEOPLE IN CONTROL</span><b>✳</b><span>MAKE KNOWLEDGE USEFUL</span><b>✳</b><span>BUILD FOR THE WORK</span><b>✳</b><span>KEEP PEOPLE IN CONTROL</span><b>✳</b></div></div>

    <section className={styles.intro} id="approach">
      <div className={styles.sectionIndex}><span>01 / THE IDEA</span><span>SCROLL TO EXPLORE ↓</span></div>
      <div className={styles.introBody}><div><p className={styles.eyebrow}>AI SHOULD FIT THE WORK</p><h2>Useful AI starts<br/>with <em>understanding.</em></h2></div>
        <div className={styles.introAside}><p>The best AI system is not a demo looking for a problem. It starts with the information your team already has, the decisions it needs to make, and the work that should get easier.</p><p>GET brings strategy and engineering together to turn that context into tools people can trust and use.</p><a className={styles.textLink} href="#contact">How we can help <span>↗</span></a></div>
      </div>
    </section>

    <section className={styles.work} id="work">
      <div className={styles.sectionHead}><div><p className={styles.eyebrow}>02 / SELECTED WORK</p><h2>Built for the<br/><em>real world.</em></h2></div><p>Different industries. Different challenges.<br/>One principle: make the tool useful on day one.</p></div>
      <div className={styles.projectList}>{projects.map((p) => <article className={styles.project + " " + p[5]} key={p[0]}>
        <div className={styles.projectMeta}><span>{p[0]}</span><span>{p[2]}</span></div>
        <div className={styles.projectMark} aria-hidden="true"><span>{p[4]}</span><i>✳</i></div>
        <div className={styles.projectCopy}><h3>{p[1]}</h3><p>{p[3]}</p><span className={styles.status}><i/> {p[2].split("·")[1].trim().toUpperCase()}</span></div>
        <span className={styles.projectArrow} aria-hidden="true">↗</span>
      </article>)}</div>
      <div className={styles.workNote}><span>THE COMMON THREAD</span><p>Human expertise in. <b>Better work out.</b></p></div>
    </section>

    <section className={styles.editorial}>
      <div className={styles.editorialCopy}><p className={styles.eyebrow}>CONTEXT IS THE ADVANTAGE</p><h2>Not another<br/>chat window.</h2><p>We connect language models to the right information, rules, and review steps—so an answer can become a decision, a document, or a better next move.</p><a className={styles.textLink} href="#approach">See how we think <span>↗</span></a><span className={styles.verticalNote}>STRATEGY <b>×</b> SYSTEMS <b>×</b> PEOPLE</span></div>
      <div className={styles.imageCollage} aria-label="Editorial collage of markets and city life">
        <div className={styles.imageWall} role="img" aria-label="Street sign on Wall Street"/><div className={styles.imageCity} role="img" aria-label="Urban skyline"/><div className={styles.imageMarket} role="img" aria-label="Stock market data"/>
        <div className={styles.collageStamp}><span>GET</span><small>IDEAS INTO<br/>ACTION</small></div><span className={styles.collageCaption}>LOOK CLOSER. BUILD WHAT MATTERS.</span>
      </div>
    </section>

    <section className={styles.method}>
      <div className={styles.methodHead}><p className={styles.eyebrow}>03 / HOW WE WORK</p><h2>From the messy middle<br/>to <em>something useful.</em></h2></div>
      <div className={styles.steps}>
        <article><span>01</span><h3>Understand the work</h3><p>Learn the decisions, constraints, and handoffs behind the request.</p></article>
        <article><span>02</span><h3>Shape the system</h3><p>Map the data, tools, models, and human review points to the job.</p></article>
        <article><span>03</span><h3>Build and learn</h3><p>Put a focused version in people’s hands, then improve it with use.</p></article>
        <article><span>04</span><h3>Keep it accountable</h3><p>Make sources visible and leave important decisions with people.</p></article>
      </div>
    </section>

    <section className={styles.team} id="team">
      <div className={styles.teamIntro}><p className={styles.eyebrow}>04 / THE PEOPLE</p><h2>Small team.<br/><em>Close to the work.</em></h2><p>Strategy and engineering, working side by side from the first question to the live tool.</p></div>
      <div className={styles.people}>{people.map((p, i) => <article className={styles.person} key={p[0]}>
        <div className={styles.portrait} style={{backgroundImage: "url('" + p[2] + "')"}} role="img" aria-label={"Portrait of " + p[0]}><span>0{i + 1}</span></div><h3>{p[0]}</h3><p>{p[1]}</p>
      </article>)}</div>
    </section>

    <section className={styles.contact} id="contact"><div className={styles.contactOrbit} aria-hidden="true"/>
      <p className={styles.eyebrow}>HAVE A GOOD PROBLEM?</p><h2>Let’s make it<br/><em>work better.</em></h2>
      <p>Tell us where your team gets stuck. We’ll help you figure out whether AI can make a useful difference.</p>
      <a className={styles.purpleButton} href="https://www.thisisget.com/contact">Start a conversation <span>↗</span></a>
      <span className={styles.contactFine}>GET RESOURCES GROUP · CHARLESTON, SOUTH CAROLINA</span>
    </section>

    <footer className={styles.footer}><a className={styles.logo} href="#top"><span>GET</span><small>RESOURCES<br/>GROUP</small></a><span>INDEPENDENT THINKING. PURPOSE-BUILT SYSTEMS.</span><a href="https://www.thisisget.com">THISISGET.COM ↗</a><small>© {new Date().getFullYear()} GET Resources Group</small></footer>
  </main>;
}
