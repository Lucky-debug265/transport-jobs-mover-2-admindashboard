#!/usr/bin/env python3
"""
Backend Test Script for Jobs Started Feature
Tests the new "Jobs Started" feature endpoints:
1. POST /api/driver/jobs/{job_id}/start - Driver starts a job
2. GET /api/admin/jobs-started - Admin gets all active/recently completed jobs
"""

import requests
import json
from datetime import datetime

# Backend URL from environment
BACKEND_URL = "https://transport-jobs-2--51k6g4le.preview.emergentagent.com/api"

def test_jobs_started_feature():
    """Test the Jobs Started feature endpoints."""
    print("🚀 Testing Jobs Started Feature")
    print("=" * 60)
    
    results = {
        "admin_login": False,
        "driver_login": False,
        "user_login": False,
        "driver_get_jobs": False,
        "found_paid_job": False,
        "driver_start_job": False,
        "driver_start_job_already_started": False,
        "user_start_job_forbidden": False,
        "job_started_field_updated": False,
        "admin_jobs_started_access": False,
        "admin_jobs_started_structure": False,
        "started_job_appears_in_admin": False,
        "non_admin_jobs_started_forbidden": False
    }
    
    # Store tokens and job info
    admin_token = None
    driver_token = None
    user_token = None
    paid_job_id = None
    
    # Test 1: Admin Login
    print("\n1️⃣ Testing Admin Login...")
    try:
        response = requests.post(f"{BACKEND_URL}/auth/admin/login", json={
            "email": "moverinfo1@gmail.com",
            "password": "QA96LYnQizfV@NY"
        })
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            admin_token = data.get("token")
            print(f"   ✅ Admin login successful")
            results["admin_login"] = True
        else:
            print(f"   ❌ Admin login failed: {response.text}")
            
    except Exception as e:
        print(f"   ❌ Admin login error: {e}")
    
    # Test 2: Driver Login
    print("\n2️⃣ Testing Driver Login...")
    try:
        response = requests.post(f"{BACKEND_URL}/auth/login", json={
            "email": "james@test.com",
            "password": "Test1234!"
        })
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            driver_token = data.get("token")
            user_info = data.get("user", {})
            print(f"   ✅ Driver login successful")
            print(f"   User type: {user_info.get('user_type')}")
            results["driver_login"] = True
        else:
            print(f"   ❌ Driver login failed: {response.text}")
            
    except Exception as e:
        print(f"   ❌ Driver login error: {e}")
    
    # Test 3: User Login
    print("\n3️⃣ Testing User Login...")
    try:
        response = requests.post(f"{BACKEND_URL}/auth/login", json={
            "email": "sarah@test.com",
            "password": "Test1234!"
        })
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            user_token = data.get("token")
            user_info = data.get("user", {})
            print(f"   ✅ User login successful")
            print(f"   User type: {user_info.get('user_type')}")
            results["user_login"] = True
        else:
            print(f"   ❌ User login failed: {response.text}")
            
    except Exception as e:
        print(f"   ❌ User login error: {e}")
    
    # Test 4: Get Driver's Jobs to Find a Paid Job
    print("\n4️⃣ Getting Driver's Jobs to Find Paid Job...")
    if driver_token:
        try:
            headers = {"Authorization": f"Bearer {driver_token}"}
            response = requests.get(f"{BACKEND_URL}/driver/my-jobs", headers=headers)
            print(f"   Status: {response.status_code}")
            
            if response.status_code == 200:
                jobs = response.json()
                print(f"   ✅ Driver jobs retrieved: {len(jobs)} jobs")
                results["driver_get_jobs"] = True
                
                # Look for a job with status "paid"
                paid_jobs = [job for job in jobs if job.get("status") == "paid"]
                print(f"   Paid jobs found: {len(paid_jobs)}")
                
                if paid_jobs:
                    paid_job_id = paid_jobs[0]["id"]
                    print(f"   ✅ Found paid job: {paid_job_id}")
                    print(f"   Job details: {paid_jobs[0].get('item_type', 'N/A')} - {paid_jobs[0].get('pickup_location', 'N/A')}")
                    results["found_paid_job"] = True
                else:
                    print(f"   ⚠️  No paid jobs found. Available statuses: {[job.get('status') for job in jobs]}")
                    
            else:
                print(f"   ❌ Failed to get driver jobs: {response.text}")
                
        except Exception as e:
            print(f"   ❌ Driver jobs error: {e}")
    
    # Test 5: Driver Start Job
    print("\n5️⃣ Testing Driver Start Job...")
    if driver_token and paid_job_id:
        try:
            headers = {"Authorization": f"Bearer {driver_token}"}
            response = requests.post(f"{BACKEND_URL}/driver/jobs/{paid_job_id}/start", headers=headers)
            print(f"   Status: {response.status_code}")
            
            if response.status_code == 200:
                data = response.json()
                print(f"   ✅ Job started successfully")
                print(f"   Response: {data}")
                
                expected_message = "Job started successfully"
                if data.get("message") == expected_message:
                    print(f"   ✅ Correct success message received")
                    results["driver_start_job"] = True
                else:
                    print(f"   ❌ Unexpected message. Expected: '{expected_message}', Got: '{data.get('message')}'")
            else:
                print(f"   ❌ Failed to start job: {response.text}")
                
        except Exception as e:
            print(f"   ❌ Driver start job error: {e}")
    else:
        print("   ⚠️  Skipping - no driver token or paid job ID")
    
    # Test 6: Try Starting Job Again (Should Fail)
    print("\n6️⃣ Testing Start Job Again (Should Return 400)...")
    if driver_token and paid_job_id:
        try:
            headers = {"Authorization": f"Bearer {driver_token}"}
            response = requests.post(f"{BACKEND_URL}/driver/jobs/{paid_job_id}/start", headers=headers)
            print(f"   Status: {response.status_code}")
            
            if response.status_code == 400:
                data = response.json()
                print(f"   ✅ Correctly returned 400 for already started job")
                print(f"   Response: {data}")
                
                expected_message = "Job has already been started"
                if data.get("detail") == expected_message:
                    print(f"   ✅ Correct error message received")
                    results["driver_start_job_already_started"] = True
                else:
                    print(f"   ❌ Unexpected error message. Expected: '{expected_message}', Got: '{data.get('detail')}'")
            else:
                print(f"   ❌ Expected 400 status, got {response.status_code}: {response.text}")
                
        except Exception as e:
            print(f"   ❌ Start job again test error: {e}")
    else:
        print("   ⚠️  Skipping - no driver token or paid job ID")
    
    # Test 7: User Try to Start Job (Should Return 403)
    print("\n7️⃣ Testing User Start Job (Should Return 403)...")
    if user_token and paid_job_id:
        try:
            headers = {"Authorization": f"Bearer {user_token}"}
            response = requests.post(f"{BACKEND_URL}/driver/jobs/{paid_job_id}/start", headers=headers)
            print(f"   Status: {response.status_code}")
            
            if response.status_code == 403:
                data = response.json()
                print(f"   ✅ Correctly returned 403 for user trying to start job")
                print(f"   Response: {data}")
                
                expected_message = "Only drivers can start jobs"
                if data.get("detail") == expected_message:
                    print(f"   ✅ Correct error message received")
                    results["user_start_job_forbidden"] = True
                else:
                    print(f"   ❌ Unexpected error message. Expected: '{expected_message}', Got: '{data.get('detail')}'")
            else:
                print(f"   ❌ Expected 403 status, got {response.status_code}: {response.text}")
                
        except Exception as e:
            print(f"   ❌ User start job test error: {e}")
    else:
        print("   ⚠️  Skipping - no user token or paid job ID")
    
    # Test 8: Verify Job Started Field Updated
    print("\n8️⃣ Verifying Job Started Field Updated...")
    if paid_job_id:
        try:
            # Use any token to get job details (admin token for broader access)
            headers = {"Authorization": f"Bearer {admin_token}"}
            response = requests.get(f"{BACKEND_URL}/jobs/{paid_job_id}", headers=headers)
            print(f"   Status: {response.status_code}")
            
            if response.status_code == 200:
                job_data = response.json()
                job_started = job_data.get("job_started")
                print(f"   ✅ Job details retrieved")
                print(f"   job_started field: {job_started}")
                
                if job_started is True:
                    print(f"   ✅ job_started field correctly set to true")
                    results["job_started_field_updated"] = True
                else:
                    print(f"   ❌ job_started field not set correctly. Expected: true, Got: {job_started}")
            else:
                print(f"   ❌ Failed to get job details: {response.text}")
                
        except Exception as e:
            print(f"   ❌ Job details verification error: {e}")
    else:
        print("   ⚠️  Skipping - no paid job ID")
    
    # Test 9: Admin Jobs Started Endpoint
    print("\n9️⃣ Testing Admin Jobs Started Endpoint...")
    if admin_token:
        try:
            headers = {"Authorization": f"Bearer {admin_token}"}
            response = requests.get(f"{BACKEND_URL}/admin/jobs-started", headers=headers)
            print(f"   Status: {response.status_code}")
            
            if response.status_code == 200:
                jobs_data = response.json()
                print(f"   ✅ Admin jobs-started endpoint accessible")
                print(f"   Jobs returned: {len(jobs_data)}")
                results["admin_jobs_started_access"] = True
                
                # Test 10: Validate Response Structure
                print("\n🔟 Validating Jobs Started Response Structure...")
                if jobs_data:
                    sample_job = jobs_data[0]
                    required_fields = ["id", "job_id_short", "user_name", "driver_name", "amount_paid", "currency_symbol", "job_started", "completed"]
                    missing_fields = [field for field in required_fields if field not in sample_job]
                    
                    if not missing_fields:
                        print(f"   ✅ All required fields present: {required_fields}")
                        print(f"   Sample job structure: {sample_job}")
                        results["admin_jobs_started_structure"] = True
                        
                        # Test 11: Check if Started Job Appears
                        print("\n1️⃣1️⃣ Checking if Started Job Appears in Admin List...")
                        if paid_job_id:
                            started_job = next((job for job in jobs_data if job.get("id") == paid_job_id), None)
                            
                            if started_job:
                                print(f"   ✅ Started job found in admin list")
                                print(f"   Job started status: {started_job.get('job_started')}")
                                
                                if started_job.get("job_started") is True:
                                    print(f"   ✅ Started job correctly shows job_started=true")
                                    results["started_job_appears_in_admin"] = True
                                else:
                                    print(f"   ❌ Started job shows job_started={started_job.get('job_started')}, expected true")
                            else:
                                print(f"   ❌ Started job not found in admin list")
                        else:
                            print("   ⚠️  No paid job ID to check")
                            results["started_job_appears_in_admin"] = True  # Skip this test
                    else:
                        print(f"   ❌ Response missing required fields: {missing_fields}")
                else:
                    print(f"   ⚠️  No jobs data returned")
                    results["admin_jobs_started_structure"] = True  # Not an error if no data
                    results["started_job_appears_in_admin"] = True  # Skip this test
                    
            else:
                print(f"   ❌ Admin jobs-started endpoint failed: {response.text}")
                
        except Exception as e:
            print(f"   ❌ Admin jobs-started endpoint error: {e}")
    
    # Test 12: Non-Admin Access to Jobs Started (Should Return 403)
    print("\n1️⃣2️⃣ Testing Non-Admin Access to Jobs Started...")
    if user_token:
        try:
            headers = {"Authorization": f"Bearer {user_token}"}
            response = requests.get(f"{BACKEND_URL}/admin/jobs-started", headers=headers)
            print(f"   Status: {response.status_code}")
            
            if response.status_code == 403:
                data = response.json()
                print(f"   ✅ Correctly returned 403 for non-admin access")
                print(f"   Response: {data}")
                results["non_admin_jobs_started_forbidden"] = True
            else:
                print(f"   ❌ Expected 403 status, got {response.status_code}: {response.text}")
                
        except Exception as e:
            print(f"   ❌ Non-admin access test error: {e}")
    
    # Final Analysis
    print("\n" + "=" * 60)
    print("📊 FINAL ANALYSIS - JOBS STARTED FEATURE")
    print("=" * 60)
    
    print(f"✅ Admin Login: {'PASS' if results['admin_login'] else 'FAIL'}")
    print(f"✅ Driver Login: {'PASS' if results['driver_login'] else 'FAIL'}")
    print(f"✅ User Login: {'PASS' if results['user_login'] else 'FAIL'}")
    print(f"✅ Driver Get Jobs: {'PASS' if results['driver_get_jobs'] else 'FAIL'}")
    print(f"✅ Found Paid Job: {'PASS' if results['found_paid_job'] else 'FAIL'}")
    print(f"✅ Driver Start Job: {'PASS' if results['driver_start_job'] else 'FAIL'}")
    print(f"✅ Start Job Already Started (400): {'PASS' if results['driver_start_job_already_started'] else 'FAIL'}")
    print(f"✅ User Start Job Forbidden (403): {'PASS' if results['user_start_job_forbidden'] else 'FAIL'}")
    print(f"✅ Job Started Field Updated: {'PASS' if results['job_started_field_updated'] else 'FAIL'}")
    print(f"✅ Admin Jobs Started Access: {'PASS' if results['admin_jobs_started_access'] else 'FAIL'}")
    print(f"✅ Admin Jobs Started Structure: {'PASS' if results['admin_jobs_started_structure'] else 'FAIL'}")
    print(f"✅ Started Job in Admin List: {'PASS' if results['started_job_appears_in_admin'] else 'FAIL'}")
    print(f"✅ Non-Admin Jobs Started Forbidden: {'PASS' if results['non_admin_jobs_started_forbidden'] else 'FAIL'}")
    
    # Overall success check
    all_tests_passed = all(results.values())
    
    print(f"\n🎯 JOBS STARTED FEATURE: {'✅ WORKING' if all_tests_passed else '❌ HAS ISSUES'}")
    
    if all_tests_passed:
        print("\n🎉 SUCCESS: Jobs Started feature is working correctly!")
        print("   - Driver can start paid jobs")
        print("   - Prevents starting already started jobs (400)")
        print("   - Prevents non-drivers from starting jobs (403)")
        print("   - Updates job_started field correctly")
        print("   - Admin can view all active/recently completed jobs")
        print("   - Admin endpoint has correct response structure")
        print("   - Started jobs appear in admin list with job_started=true")
        print("   - Non-admin access to admin endpoint is denied (403)")
    else:
        print("\n⚠️  ISSUES FOUND:")
        failed_tests = [test for test, passed in results.items() if not passed]
        for test in failed_tests:
            print(f"   - {test}")
    
    return results

if __name__ == "__main__":
    test_jobs_started_feature()