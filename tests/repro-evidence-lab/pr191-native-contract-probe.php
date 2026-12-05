<?php
/** Real native APIs with the exact PR191 product checkout on the existing synthetic WU21 lab. */
if (!defined('ABSPATH')) { exit(1); }
$dir = getenv('WU21_ARTIFACT_DIR');
$check = static function ($condition, string $reason): void { if (!$condition) throw new RuntimeException($reason); };
$read = static function (string $name) use ($dir): array {
    return json_decode(file_get_contents($dir.'/'.$name), true, 512, JSON_THROW_ON_ERROR);
};
$runtime = $read('runtime.json');
$seed = $read('fixture-manifest.json');
$source = getenv('GPP_PR191_SOURCE');
$evidence = ['schema_version'=>'1.0.0','status'=>'FAIL','scope'=>'EXACT_PR191_PRODUCT_SOURCE_ON_PR192_SYNTHETIC_LAB__PHP_NATIVE_API_SHARED_GUARD_AND_SHORTCODE_CALLBACK_ONLY',
    'lab_repository'=>$runtime['repository'],'workflow'=>$runtime['workflow'],'packages'=>$runtime['plugins'],
    'product_head'=>getenv('GPP_PR191_HEAD'),'product_tree'=>getenv('GPP_PR191_TREE'),'cases'=>[]];
$case = static function (string $id, callable $fn) use (&$evidence): void {
    try { $evidence['cases'][]=['id'=>$id,'status'=>'PASS','details'=>$fn()]; }
    catch (Throwable $e) { $evidence['cases'][]=['id'=>$id,'status'=>'FAIL','reason'=>$e->getMessage()]; }
};
$ids = static function (array $rows) use ($check): array {
    $out=[]; foreach ($rows as $row) {
        $value=$row['id']??null;
        $check((is_int($value)||is_string($value))&&preg_match('/^[1-9][0-9]*$/D',(string)$value)&& (string)(int)$value===(string)$value,'Invalid native ID');
        $id=(int)$value; $check(!isset($out[$id]),'Duplicate native ID'); $out[$id]=$id;
    } $out=array_values($out); sort($out,SORT_NUMERIC); return $out;
};
$norm = static function (string $v): string { return trim(preg_replace('/\s+/u',' ',html_entity_decode($v,ENT_QUOTES|ENT_HTML5,'UTF-8'))); };
$cls = \GravityPresentationProfiles\SRWF\GravityFlow\Inbox2Shortcode::class;
try {
    $check($source && realpath((new ReflectionClass($cls))->getFileName())===realpath($source.'/src/SRWF/GravityFlow/Inbox2Shortcode.php'),'Wrong executing product source');
    $check($runtime['repository']['commit_sha']===getenv('GPP_WU21_REPOSITORY_SHA') && $runtime['workflow']['run_id']===getenv('GITHUB_RUN_ID') && $runtime['workflow']['run_attempt']===getenv('GITHUB_RUN_ATTEMPT'),'Lab run identity mismatch');
    $check($runtime['package_intent']==='exploration' && $runtime['plugins']['gravity_flow']['zip_sha256']===getenv('WU21_FLOW_SHA256') && $runtime['plugins']['gravity_forms']['zip_sha256']===getenv('WU21_GF_SHA256'),'Package identity mismatch');
    $check(GRAVITY_FLOW_VERSION===$runtime['plugins']['gravity_flow']['runtime_version'] && GFForms::$version===$runtime['plugins']['gravity_forms']['runtime_version'],'Runtime version mismatch');
    $check($seed['data_class']==='SYNTHETIC_NON_PII' && $seed['operator']['login']==='bootstrap_admin' && $seed['viewer']['login']==='wu21_viewer','Wrong fixture');
    $check($seed===get_option('gpp_wu21_fixture_manifest'),'Seed manifest drift');
    $check(count($seed['entry_records'])===25 && count(array_unique($seed['entry_ids']))===25,'Seed incomplete');
    $nativePage=(int)$seed['frontend_inbox_page_id'];
    $model=gravity_flow()->container()->get(\Gravity_Flow\Gravity_Flow\Inbox\Inbox_Service_Provider::TASK_MODEL);
    $check($model instanceof \Gravity_Flow\Gravity_Flow\Inbox\Models\Task,'Task model unavailable');
    $evidence['product_class_sha256']=hash_file('sha256',(new ReflectionClass($cls))->getFileName());
    // Test the same invocation shape as PR191, not its private implementation or a replacement host.
    foreach ($seed['forms'] as $form) {
        $fid=(int)$form['form_id']; $expected=[];
        foreach ($seed['entry_records'] as $record) if ((int)$record['form_id']===$fid) {
            $check((int)$record['step_id']===(int)$form['step_id'],'Independent seed step mismatch');
            $expected[(int)$record['entry_id']]=$record;
        }
        $expectedIds=array_keys($expected); sort($expectedIds,SORT_NUMERIC);
        $check(count($expectedIds)>0,'Empty form seed');
        foreach (['operator','viewer'] as $actor) {
            $case('NATIVE-'.$form['key'].'-'.$actor, static function () use ($seed,$actor,$fid,$nativePage,$model,$expected,$expectedIds,$ids,$norm,$check,$form) {
                wp_set_current_user((int)$seed[$actor]['id']);
                $wanted=$actor==='operator'?$expectedIds:[];
                $args=apply_filters('gravityflow_inbox_args',array_merge(Gravity_Flow_Inbox::get_defaults(),['form_id'=>$fid,'paging'=>['offset'=>0,'page_size'=>2001]]));
                $check(is_array($args),'Public membership args invalid');
                $total=0; $public=Gravity_Flow_API::get_inbox_entries($args,$total);
                $check(is_array($public)&& (int)$total===count($wanted) && $ids($public)===$wanted,'Public membership differs from independent seed');
                $taskArgs=['form_id'=>$fid,'paging'=>['offset'=>0,'page_size'=>2001],'is_shortcode'=>true,'context_key'=>'','detail_base_url'=>add_query_arg(['page'=>'gravityflow-inbox','view'=>'entry'],get_permalink($nativePage))];
                $defs=$model->get_table_header_defs($taskArgs); $tasks=$model->get_inbox_tasks($taskArgs);
                $check(is_array($defs)&&is_array($tasks)&&$ids($tasks)===$wanted,'Task Model membership differs from independent seed');
                $details=['expected_ids'=>$wanted,'public_ids'=>$ids($public),'task_ids'=>$ids($tasks),'cells_checked'=>0,'step_ids_checked'=>0,'synthetic_cell_witnesses'=>[],'synthetic_step_witnesses'=>[]];
                if ($actor==='viewer') return $details;
                $contract=\GravityPresentationProfiles\SRWF\GravityFlow\InboxTableHeaderPresentation::initialGeometryContract(['form_id'=>$fid]);
                $check(is_array($contract)&&count($contract['column_ids']??[])===5,'Five-column binding unavailable');
                $columns=['student_name'=>$contract['column_ids'][1],'national_id'=>$contract['column_ids'][2],'school_grade'=>$contract['column_ids'][3]];
                $keys=[]; foreach ($columns as $semantic=>$column) {
                    $matches=array_values(array_filter($defs,static fn($def)=>(string)($def['field']??'')===(string)$column));
                    $check(count($matches)===1 && is_string($matches[0]['displayKey']??null),'Native display mapping missing or ambiguous: '.$semantic);
                    $keys[$semantic]=$matches[0]['displayKey'];
                }
                foreach ($tasks as $task) {
                    $id=(int)$task['id']; $record=$expected[$id];
                    $values=['student_name'=>$record['student_name'],'national_id'=>$record['national_id'],'school_grade'=>$record['school'].' — '.$record['grade_group']];
                    foreach ($keys as $semantic=>$key) {
                        $check(isset($task[$key]) && is_scalar($task[$key]),'Missing native display cell: '.$semantic);
                        $observed=$norm((string)$task[$key]); $wantedCell=$norm($values[$semantic]);
                        $check($observed===$wantedCell,'Independent synthetic cell mismatch: '.$semantic.' entry '.$id);
                        $details['synthetic_cell_witnesses'][]=['entry_id'=>$id,'semantic'=>$semantic,'expected'=>$wantedCell,'observed'=>$observed];
                        $details['cells_checked']++;
                    }
                    $url=wp_parse_url($task['url_entry']??''); $base=wp_parse_url(get_permalink($nativePage));
                    parse_str($url['query']??'',$query);
                    $check(($url['scheme']??null)===$base['scheme']&&($url['host']??null)===$base['host']&&($url['port']??null)===($base['port']??null)&&($url['path']??null)===$base['path']&&($query['page']??null)==='gravityflow-inbox'&&($query['view']??null)==='entry'&&($query['id']??null)===(string)$fid&&($query['lid']??null)===(string)$id,'Native detail URL identity mismatch');
                    $entry=GFAPI::get_entry($id); $check(is_array($entry)&&(int)$entry['form_id']===$fid&&$entry['date_created']===$record['date_created'],'Actual entry identity or chronology mismatch');
                    $step=(new Gravity_Flow_API($fid))->get_current_step($entry);
                    $check($step&&(int)$step->get_id()===(int)$record['step_id'],'Native workflow step mismatch'); $details['step_ids_checked']++;
                    $details['synthetic_step_witnesses'][]=['entry_id'=>$id,'expected_step_id'=>(int)$record['step_id'],'observed_step_id'=>(int)$step->get_id(),'expected_date_created'=>$record['date_created'],'observed_date_created'=>$entry['date_created']];
                }
                return $details;
            });
        }
    }
    // Exact current PR191 guard must still fail closed on the unqualified alternate.
    $case('PR191-CURRENT-GUARD',static function () use ($cls,$seed,$nativePage,$check) {
        wp_set_current_user((int)$seed['operator']['id']);
        $method=new ReflectionMethod($cls,'snapshotRows');
        $value=$method->invoke(null,['form_id'=>(int)$seed['forms'][0]['form_id'],'native_page_id'=>$nativePage]);
        $check(is_wp_error($value)&&$value->get_error_code()==='ciq2_unsupported_host_version','Interim version guard did not fail closed');
        return ['reason'=>$value->get_error_code(),'product_rows_admitted'=>false,'scope'=>'REAL_SHARED_SERVER_GUARD__NOT_SHORTCODE_OR_ATOMIC_HTTP'];
    });
    $case('PR191-CURRENT-SHORTCODE-FALLBACK',static function () use ($seed,$nativePage,$check) {
        $fid=(int)$seed['forms'][0]['form_id'];
        wp_set_current_user((int)$seed['operator']['id']);
        $shortcode='[gpp_inbox_2 form="'.$fid.'" native_page="'.$nativePage.'"]';
        $page=wp_insert_post(['post_type'=>'page','post_status'=>'publish','post_title'=>'WU21 PR191 guard probe','post_content'=>$shortcode],true);
        $check(!is_wp_error($page)&&(int)$page>0,'Synthetic shortcode page creation failed');
        $prior=$GLOBALS['wp_query'];
        try {
            $GLOBALS['wp_query']=new WP_Query(['page_id'=>(int)$page]);
            $check(get_queried_object_id()===(int)$page,'WordPress page context mismatch');
            $out=[];
            foreach (['operator','viewer','anonymous'] as $actor) {
                wp_set_current_user($actor==='anonymous'?0:(int)$seed[$actor]['id']);
                $html=do_shortcode($shortcode);
                $check(!str_contains($html,'data-ciq2-entry')&&!str_contains($html,'SYN-A-'),'Unqualified snapshot leaked task data');
                $hasFallback=str_contains($html,'data-ciq2-native-fallback');
                $check($hasFallback===($actor!=='anonymous'),'Wrong fallback visibility: '.$actor);
                if ($hasFallback) $check(str_contains($html,'href="'.esc_url(get_permalink($nativePage)).'"'),'Wrong native continuation URL');
                $out[$actor]=['fallback'=>$hasFallback,'task_data'=>false];
            }
            return ['actors'=>$out,'scope'=>'REAL_WORDPRESS_SHORTCODE_CALLBACK_IN_SYNTHETIC_WP_QUERY__NOT_HTTP'];
        } finally {
            $GLOBALS['wp_query']=$prior;
            wp_set_current_user((int)$seed['operator']['id']);
            $check((bool)wp_delete_post((int)$page,true)&&null===get_post((int)$page),'Synthetic page cleanup failed');
        }
    });
    $check(count($evidence['cases'])===6,'Incomplete case set');
    $evidence['status']=count(array_filter($evidence['cases'],static fn($c)=>$c['status']==='PASS'))===6?'PASS':'FAIL';
} catch (Throwable $e) { $evidence['error']=$e->getMessage(); }
finally {
    wp_set_current_user(0);
    $bytes=json_encode($evidence,JSON_THROW_ON_ERROR|JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES)."\n";
    $file=$dir.'/pr191-native-contract-probe.json';
    $fp=fopen($file,'xb'); if (!$fp || fwrite($fp,$bytes)!==strlen($bytes)||!fclose($fp)||file_get_contents($file)!==$bytes) throw new RuntimeException('PR191 probe evidence write/readback failed');
}
foreach ($evidence['cases'] as $result) echo $result['id'].' '.$result['status'].PHP_EOL;
if ($evidence['status']!=='PASS') exit(1);
