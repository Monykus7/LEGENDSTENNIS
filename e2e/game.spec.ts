import{test,expect,type Page}from'@playwright/test';
test('dashboard renders for visual review',async({page},testInfo)=>{await page.goto('/');await expect(page.getByRole('heading',{name:'Welcome back, Alex.'})).toBeVisible();await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:`artifacts/tennis-legends-${testInfo.project.name}.png`,fullPage:true});});
async function go(page:Page,label:string){if(await page.getByRole('button',{name:'Open navigation',exact:true}).isVisible())await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('button',{name:label}).click();}
test('autosaves a searchable pick and keeps it after reload',async({page})=>{
  await page.goto('/');await expect(page.getByRole('heading',{name:'Welcome back, Alex.'})).toBeVisible();
  await page.getByRole('button',{name:'Women’s bottom half: Choose your player',exact:true}).click();
  await page.getByRole('textbox',{name:'Search players'}).fill('swiatek');
  await page.getByRole('button',{name:/Iga Świątek/}).click();
  await expect(page.getByRole('button',{name:'Women’s bottom half: Iga Świątek',exact:true})).toBeVisible();
  await page.reload();await expect(page.getByRole('button',{name:'Women’s bottom half: Iga Świątek',exact:true})).toBeVisible();
});
test('single-tour event has two picks and one final winner pick',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'Australian Open In play',exact:true}).click();await page.getByRole('button',{name:/Rotterdam Open.*500 series/}).click();await go(page,'My picks');
  await expect(page.locator('.pick-card')).toHaveCount(2);await expect(page.getByRole('button',{name:/Men’s top half:/})).toBeVisible();await page.getByRole('tab',{name:/Final/}).last().click();await expect(page.locator('.pick-card')).toHaveCount(1);
});
test('lobby creation, standings, and locked-pick reveal work',async({page})=>{
  await page.goto('/');await go(page,'My lobbies');await page.getByRole('button',{name:'Create lobby',exact:true}).click();await page.getByLabel('Lobby name').fill('The Test Legends');await page.getByRole('button',{name:'Create your lobby'}).click();await expect(page.getByRole('heading',{name:'The Test Legends'}).last()).toBeVisible();
  await expect(page.getByRole('cell',{name:'Alex Morgan You'})).toBeVisible();await page.getByRole('button',{name:'Lobby picks'}).click();await expect(page.getByText('The round, revealed.')).toBeVisible();
});
test('manual score entry updates points and locks enforce read-only selection',async({page})=>{
  await page.goto('/');if(await page.getByRole('button',{name:'Open navigation',exact:true}).isVisible())await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.getByRole('button',{name:'Admin console',exact:true}).click();
  await page.getByLabel('Completed sets (side A first)').fill('6-4 6-4 6-4');await page.getByRole('button',{name:'Save result & update points'}).click();await expect(page.getByRole('status')).toContainText('Result saved');
  await page.getByRole('button',{name:'Lock now',exact:true}).first().click();await expect(page.getByRole('status')).toContainText('Round locked');
  await go(page,'My picks');await page.getByRole('button',{name:/Men’s top half:/}).click();await expect(page.getByText('Selections are final.',{exact:false})).toBeVisible();await expect(page.locator('.candidate').first()).toBeDisabled();
});
test('pages fit mobile width without horizontal document overflow',async({page})=>{
  await page.goto('/');for(const label of['Overview','My picks','The draw','Live scores','My lobbies','Leaderboards']){await go(page,label);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});
