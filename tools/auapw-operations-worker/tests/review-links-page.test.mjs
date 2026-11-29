import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { renderPublicReviewPage } from '../src/review-links-page.js';

test('public reviews use exact supplied logo and safe, attributable customer links',()=>{
 const template=readFileSync(new URL('../src/ui.html',import.meta.url),'utf8');
 const logo=template.match(/href="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)"/)?.[1];
 assert.ok(logo);assert.equal(createHash('sha256').update(Buffer.from(logo.split(',')[1],'base64')).digest('hex'),'3420faf9033efcee358f7b753665c6b47a0fd98cc10ee75e094a1b0427c8c3da');
 const html=renderPublicReviewPage({links:[{label:'Trustpilot',listingUrl:'https://www.trustpilot.com/review/auapw.com',reviewUrl:'https://www.trustpilot.com/evaluate/auapw.com'}]},logo,'test-nonce');
 assert.match(html,/Write a review/);assert.match(html,/Read reviews on Trustpilot/);assert.ok(html.includes('https://www.trustpilot.com/evaluate/auapw.com'));assert.ok(html.includes(logo));
 assert.match(html,/All customers are welcome to leave an honest review/);assert.match(html,/prefers-reduced-motion/);assert.match(html,/Pause background animation/);assert.match(html,/animation-play-state:paused/);assert.doesNotMatch(html,/<script|iframe|API_KEY|ChatGPT|Claude|admin\/reviews/);
});

test('public reviews escape labels and reject active or credential-bearing URLs',()=>{
 const html=renderPublicReviewPage({links:[{label:'<img src=x onerror=alert(1)>',listingUrl:'https://www.trustpilot.com/review/example.invalid',reviewUrl:'javascript:alert(1)'},{label:'Unsafe',listingUrl:'https://user:password@example.invalid',reviewUrl:'data:text/html,unsafe'}]},'', 'nonce');
 assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);assert.doesNotMatch(html,/<img src=x|javascript:|user:password|data:text\/html|>Unsafe</);assert.match(html,/Visit our profile/);
});

test('listing-only and review-only configurations both remain usable',()=>{
 const html=renderPublicReviewPage({links:[{label:'BBB',listingUrl:'https://www.bbb.org/us/tx/irving/profile/used-auto-parts/fixture-000',reviewUrl:null},{label:'Google Maps',listingUrl:null,reviewUrl:'https://search.google.com/local/writereview?placeid=fixture'}]},'', 'nonce');
 assert.match(html,/Visit our profile/);assert.match(html,/Write a review/);assert.match(html,/Read reviews on BBB/);assert.doesNotMatch(html,/Read reviews on Google Maps|href=""/);
});

test('unconfigured public page has an honest empty state without invented ratings',()=>{
 const html=renderPublicReviewPage({links:[],storageReady:false},'', 'nonce');
 assert.match(html,/Review links are temporarily unavailable/);assert.doesNotMatch(html,/5-star|A\+|accredited|connected successfully|Write a review/);
});
